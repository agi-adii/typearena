import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  TournamentState,
  TournamentMatch,
  Difficulty,
  RaceResultEntry,
} from '@typearena/shared';
import type { RoomManager } from '../rooms/RoomManager.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const TOURNAMENT_LIFETIME_MS = 6 * 60 * 60_000;
const MAX_TOURNAMENTS = 200;

export class TournamentManager {
  private tournaments = new Map<string, TournamentState>();

  constructor(
    private io: TypedIO,
    private roomManager: RoomManager,
  ) {
    this.roomManager.setTournamentHook((tournamentId, matchId, results) => {
      this.onMatchFinished(tournamentId, matchId, results);
    });
  }

  private removeOldTournaments() {
    for (const t of this.tournaments.values()) {
      if (Date.now() - Date.parse(t.createdAt) < TOURNAMENT_LIFETIME_MS) continue;
      for (const match of t.rounds.flat()) {
        if (match.roomCode) this.roomManager.releaseTournamentRoom(match.roomCode);
      }
      this.tournaments.delete(t.id);
    }
  }

  listTournaments(): TournamentState[] {
    this.removeOldTournaments();
    return Array.from(this.tournaments.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  createTournament(
    socket: TypedSocket,
    params: { name: string; maxPlayers: 4 | 8 | 16; difficulty: Difficulty },
  ): { ok: true; tournament: TournamentState } | { ok: false; error: string } {
    const ident = this.roomManager.getPlayerIdentity(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    this.removeOldTournaments();
    const active = Array.from(this.tournaments.values());
    if (active.some((t) => t.hostId === ident.playerId && t.status === 'open')) {
      return { ok: false, error: 'You already have a tournament waiting to start.' };
    }
    if (active.length >= MAX_TOURNAMENTS) {
      return { ok: false, error: 'There are too many tournaments right now. Try again later.' };
    }

    const cleanName = params.name.trim().slice(0, 40) || 'TypeArena Knockout';
    const id = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const t: TournamentState = {
      id,
      name: cleanName,
      hostId: ident.playerId,
      maxPlayers: params.maxPlayers,
      difficulty: params.difficulty,
      status: 'open',
      participants: [
        {
          playerId: ident.playerId,
          nickname: ident.nickname,
          eliminated: false,
        },
      ],
      rounds: [],
      createdAt: new Date().toISOString(),
    };

    this.tournaments.set(id, t);
    this.io.emit('tournament:update', t);
    return { ok: true, tournament: t };
  }

  joinTournament(
    socket: TypedSocket,
    tournamentId: string,
  ): { ok: true; tournament: TournamentState } | { ok: false; error: string } {
    const ident = this.roomManager.getPlayerIdentity(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    const t = this.tournaments.get(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.status !== 'open') return { ok: false, error: 'Tournament already started.' };
    if (t.participants.some((p) => p.playerId === ident.playerId)) {
      return { ok: true, tournament: t };
    }
    if (t.participants.length >= t.maxPlayers) {
      return { ok: false, error: 'Tournament bracket is full.' };
    }

    t.participants.push({
      playerId: ident.playerId,
      nickname: ident.nickname,
      eliminated: false,
    });
    this.io.emit('tournament:update', t);
    return { ok: true, tournament: t };
  }

  startTournament(
    socket: TypedSocket,
    tournamentId: string,
  ): { ok: true; tournament: TournamentState } | { ok: false; error: string } {
    const ident = this.roomManager.getPlayerIdentity(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    const t = this.tournaments.get(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.hostId !== ident.playerId) {
      return { ok: false, error: 'Only the tournament host can start it.' };
    }
    if (t.status !== 'open') return { ok: false, error: 'Tournament already started.' };
    if (t.participants.length < 2) {
      return { ok: false, error: 'Need at least 2 participants to start.' };
    }

    // Build single-elimination power-of-2 bracket
    let bracketSize = 2;
    while (bracketSize < t.participants.length) bracketSize *= 2;
    const totalRounds = Math.log2(bracketSize);

    const rounds: TournamentMatch[][] = [];
    for (let r = 0; r < totalRounds; r++) {
      const matchCount = bracketSize / 2 ** (r + 1);
      const matches: TournamentMatch[] = [];
      for (let m = 0; m < matchCount; m++) {
        matches.push({
          id: `${t.id}-r${r}-m${m}`,
          round: r,
          matchIndex: m,
          status: 'pending',
        });
      }
      rounds.push(matches);
    }

    // Seed participants into Round 0. Every match gets one player before any gets two: a match
    // with nobody in it would never finish and the bracket would stall.
    for (let i = 0; i < rounds[0].length; i++) {
      const pA = t.participants[i];
      const pB = t.participants[rounds[0].length + i];
      const match = rounds[0][i];
      if (pA) match.playerA = { playerId: pA.playerId, nickname: pA.nickname };
      if (pB) match.playerB = { playerId: pB.playerId, nickname: pB.nickname };

      if (match.playerA && match.playerB) {
        match.status = 'ready';
        match.roomCode = this.roomManager.createRoomForTournamentMatch({
          tournamentId: t.id,
          matchId: match.id,
          playerIds: [match.playerA.playerId, match.playerB.playerId],
          difficulty: t.difficulty,
        });
      } else if (match.playerA && !match.playerB) {
        // Automatic BYE advance
        match.winnerId = match.playerA.playerId;
        match.status = 'completed';
      }
    }

    t.rounds = rounds;
    t.status = 'active';

    // Propagate any Round 0 BYEs
    for (const m of rounds[0]) {
      if (m.status === 'completed' && m.winnerId && m.playerA) {
        this.advanceWinner(t, 0, m.matchIndex, m.playerA);
      }
    }

    this.io.emit('tournament:update', t);
    return { ok: true, tournament: t };
  }

  joinMatch(
    socket: TypedSocket,
    tournamentId: string,
    matchId: string,
  ) {
    const ident = this.roomManager.getPlayerIdentity(socket.id);
    if (!ident) return { ok: false as const, error: 'Register a nickname first.' };

    const t = this.tournaments.get(tournamentId);
    if (!t) return { ok: false as const, error: 'Tournament not found.' };

    let target: TournamentMatch | undefined;
    for (const round of t.rounds) {
      const found = round.find((m) => m.id === matchId);
      if (found) {
        target = found;
        break;
      }
    }
    if (!target || !target.roomCode) {
      return { ok: false as const, error: 'Match room is not ready.' };
    }

    const isParticipant =
      target.playerA?.playerId === ident.playerId ||
      target.playerB?.playerId === ident.playerId;

    return this.roomManager.joinRoom(socket, target.roomCode, !isParticipant);
  }

  private onMatchFinished(
    tournamentId: string,
    matchId: string,
    results: RaceResultEntry[],
  ) {
    const t = this.tournaments.get(tournamentId);
    if (!t || results.length === 0) return;

    let target: TournamentMatch | undefined;
    for (const round of t.rounds) {
      const found = round.find((m) => m.id === matchId);
      if (found) {
        target = found;
        break;
      }
    }
    if (!target || target.status === 'completed') return;

    const winner = results[0];
    target.winnerId = winner.playerId;
    target.status = 'completed';

    for (const r of results) {
      if (target.playerA?.playerId === r.playerId) {
        target.playerA.wpm = r.wpm;
        target.playerA.accuracy = r.accuracy;
      }
      if (target.playerB?.playerId === r.playerId) {
        target.playerB.wpm = r.wpm;
        target.playerB.accuracy = r.accuracy;
      }
      if (r.playerId !== winner.playerId) {
        const part = t.participants.find((p) => p.playerId === r.playerId);
        if (part) part.eliminated = true;
      }
    }

    this.advanceWinner(t, target.round, target.matchIndex, {
      playerId: winner.playerId,
      nickname: winner.nickname,
    });

    this.io.emit('tournament:update', t);
  }

  private advanceWinner(
    t: TournamentState,
    roundIndex: number,
    matchIndex: number,
    winner: { playerId: string; nickname: string },
  ) {
    const nextRound = t.rounds[roundIndex + 1];
    if (!nextRound) {
      // Finals complete -> Crown champion!
      t.status = 'completed';
      t.championId = winner.playerId;
      t.championNickname = winner.nickname;
      return;
    }

    const nextMatch = nextRound[Math.floor(matchIndex / 2)];
    if (!nextMatch) return;

    if (matchIndex % 2 === 0) {
      nextMatch.playerA = { playerId: winner.playerId, nickname: winner.nickname };
    } else {
      nextMatch.playerB = { playerId: winner.playerId, nickname: winner.nickname };
    }

    if (nextMatch.playerA && nextMatch.playerB && !nextMatch.roomCode) {
      nextMatch.status = 'ready';
      nextMatch.roomCode = this.roomManager.createRoomForTournamentMatch({
        tournamentId: t.id,
        matchId: nextMatch.id,
        playerIds: [nextMatch.playerA.playerId, nextMatch.playerB.playerId],
        difficulty: t.difficulty,
      });
    }
  }
}
