import type { Server, Socket } from 'socket.io';
import {
  type ClientToServerEvents,
  type ServerToClientEvents,
  type RoomState,
  type RoomSettings,
  type RoomPlayer,
  type RaceResultEntry,
  type KeystrokeEvent,
  type ReactionEmoji,
  type Difficulty,
  computeMetrics,
  extractKeyStats,
  validateSubmission,
  calculateXpEarned,
  generateRoomCode,
  generateCertificateCode,
  generateWordText,
  pickQuote,
  pickCodeSnippet,
} from '@typearena/shared';
import type { TypeArenaDatabase } from '../db/database.js';
import { issueCertificate } from '../certificates.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface InternalPlayer extends RoomPlayer {
  socketId: string | null;
  typedText: string;
  keystrokes: KeystrokeEvent[];
  lastReactionAt: number;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

interface InternalRoom {
  code: string;
  hostId: string;
  status: RoomState['status'];
  settings: RoomSettings;
  players: Map<string, InternalPlayer>;
  spectators: Map<string, { playerId: string; nickname: string; socketId: string }>;
  text: string;
  countdownEndsAt?: number;
  raceStartedAt?: number;
  raceDurationMs?: number;
  results?: RaceResultEntry[];
  countdownTimer?: ReturnType<typeof setTimeout>;
  progressInterval?: ReturnType<typeof setInterval>;
  raceTimeoutTimer?: ReturnType<typeof setTimeout>;
  tournamentId?: string;
  matchId?: string;
  /** In a tournament match, the only players who may race; anyone else can watch */
  matchPlayerIds?: string[];
  soloStartAt?: number;
}

const DEFAULT_SETTINGS: RoomSettings = {
  mode: 'words',
  duration: 30,
  wordCount: 25,
  difficulty: 'medium',
  codeLanguage: 'javascript',
  maxPlayers: 10,
  isPrivate: true,
};

const RECONNECT_GRACE_MS = 30_000;
const COUNTDOWN_MS = 3_000;
/** How long a tournament opponent has to join once the match is ready */
const OPPONENT_WAIT_MS = 2 * 60_000;
const REACTION_COOLDOWN_MS = 450;

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToPlayer = new Map<string, { playerId: string; nickname: string; level: number }>();
  private playerToRoom = new Map<string, string>();
  private quickMatchQueue = new Map<Difficulty, string[]>();
  private onTournamentMatchFinished?: (
    tournamentId: string,
    matchId: string,
    results: RaceResultEntry[],
  ) => void;

  constructor(
    private io: TypedIO,
    private db: TypeArenaDatabase,
    private opponentWaitMs = OPPONENT_WAIT_MS,
  ) {}

  setTournamentHook(
    hook: (tournamentId: string, matchId: string, results: RaceResultEntry[]) => void,
  ) {
    this.onTournamentMatchFinished = hook;
  }

  getOnlineCount(): number {
    return this.socketToPlayer.size;
  }

  getPlayerIdentity(socketId: string) {
    return this.socketToPlayer.get(socketId) ?? null;
  }

  registerSocket(
    socket: TypedSocket,
    token: string,
    nickname: string,
  ): { ok: true; playerId: string; nickname: string } | { ok: false; error: string } {
    const res = this.db.registerPlayer(token, nickname);
    if (!res.ok) return res;

    // Switching player on one connection must not leave the old one behind in a room
    const previous = this.socketToPlayer.get(socket.id);
    if (previous && previous.playerId !== res.player.id) {
      this.cancelQuickMatch(socket);
      this.leaveCurrentRoom(socket);
    }

    this.socketToPlayer.set(socket.id, {
      playerId: res.player.id,
      nickname: res.player.nickname,
      level: res.player.level,
    });

    // Check if player was temporarily disconnected from an active room (reconnect flow!)
    const existingRoomCode = this.playerToRoom.get(res.player.id);
    if (existingRoomCode) {
      const room = this.rooms.get(existingRoomCode);
      const existingPlayer = room?.players.get(res.player.id);
      if (room && existingPlayer) {
        if (existingPlayer.disconnectTimer) {
          clearTimeout(existingPlayer.disconnectTimer);
          existingPlayer.disconnectTimer = undefined;
        }
        existingPlayer.socketId = socket.id;
        existingPlayer.connected = true;
        existingPlayer.nickname = res.player.nickname;
        socket.join(room.code);
        this.broadcastRoomState(room);
      }
      const spectator = room?.spectators.get(res.player.id);
      if (room && spectator) {
        spectator.socketId = socket.id;
        socket.join(room.code);
        this.broadcastRoomState(room);
      }
    }

    return { ok: true, playerId: res.player.id, nickname: res.player.nickname };
  }

  createRoomForTournamentMatch(params: {
    tournamentId: string;
    matchId: string;
    playerIds: string[];
    difficulty: Difficulty;
  }): string {
    const code = this.allocateUniqueCode();
    const room: InternalRoom = {
      code,
      hostId: '',
      status: 'lobby',
      settings: {
        ...DEFAULT_SETTINGS,
        mode: 'words',
        wordCount: 25,
        difficulty: params.difficulty,
        maxPlayers: 2,
        isPrivate: true,
      },
      players: new Map(),
      spectators: new Map(),
      text: '',
      tournamentId: params.tournamentId,
      matchId: params.matchId,
      matchPlayerIds: params.playerIds,
      soloStartAt: Date.now() + this.opponentWaitMs,
    };
    this.rooms.set(code, room);
    return code;
  }

  /** Turns the room of an expired tournament into an ordinary one, removed as soon as it is empty. */
  releaseTournamentRoom(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    room.tournamentId = undefined;
    room.matchId = undefined;
    room.matchPlayerIds = undefined;
    room.soloStartAt = undefined;
    if (room.players.size === 0 && room.spectators.size === 0) {
      this.clearRoomTimers(room);
      this.rooms.delete(code);
    }
  }

  createRoom(
    socket: TypedSocket,
    partial?: Partial<RoomSettings>,
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const ident = this.socketToPlayer.get(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    this.cancelQuickMatch(socket);
    this.leaveCurrentRoom(socket);

    const code = this.allocateUniqueCode();
    const settings: RoomSettings = {
      ...DEFAULT_SETTINGS,
      ...partial,
      maxPlayers: Math.min(10, Math.max(2, partial?.maxPlayers ?? 10)),
    };

    const room: InternalRoom = {
      code,
      hostId: ident.playerId,
      status: 'lobby',
      settings,
      players: new Map(),
      spectators: new Map(),
      text: '',
    };

    room.players.set(ident.playerId, this.makeInternalPlayer(ident, socket.id, true));
    this.rooms.set(code, room);
    this.playerToRoom.set(ident.playerId, code);
    socket.join(code);

    const state = this.serializeRoom(room);
    this.broadcastRoomState(room);
    return { ok: true, room: state };
  }

  joinRoom(
    socket: TypedSocket,
    code: string,
    asSpectator = false,
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const ident = this.socketToPlayer.get(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    const upper = code.trim().toUpperCase();
    const room = this.rooms.get(upper);
    if (!room) {
      return { ok: false, error: `Room "${upper}" not found.` };
    }

    // Rejoin if already in room
    if (room.players.has(ident.playerId)) {
      const p = room.players.get(ident.playerId)!;
      if (p.disconnectTimer) {
        clearTimeout(p.disconnectTimer);
        p.disconnectTimer = undefined;
      }
      p.socketId = socket.id;
      p.connected = true;
      socket.join(room.code);
      this.broadcastRoomState(room);
      return { ok: true, room: this.serializeRoom(room) };
    }

    // Every refusal comes before leaving the current room, so a failed join changes nothing
    if (!asSpectator) {
      if (room.matchPlayerIds && !room.matchPlayerIds.includes(ident.playerId)) {
        return {
          ok: false,
          error: 'Only the two opponents can race in a tournament match. You can still watch.',
        };
      }
      if (room.status === 'racing' || room.status === 'countdown') {
        return {
          ok: false,
          error: 'Race already in progress. Join as a spectator to watch live!',
        };
      }
      if (room.players.size >= room.settings.maxPlayers) {
        return {
          ok: false,
          error: `Room is full (${room.settings.maxPlayers}/${room.settings.maxPlayers}). You can still join as a spectator.`,
        };
      }
    }

    this.cancelQuickMatch(socket);
    this.leaveCurrentRoom(socket);
    // Leaving removes an empty room, which may be this one if its only spectator is joining the race
    this.rooms.set(room.code, room);

    if (asSpectator) {
      room.spectators.set(ident.playerId, {
        playerId: ident.playerId,
        nickname: ident.nickname,
        socketId: socket.id,
      });
      this.playerToRoom.set(ident.playerId, room.code);
      socket.join(room.code);
      this.broadcastRoomState(room);
      return { ok: true, room: this.serializeRoom(room) };
    }

    const becomeHost = room.hostId === '' || room.players.size === 0;
    if (becomeHost) room.hostId = ident.playerId;

    room.players.set(
      ident.playerId,
      this.makeInternalPlayer(ident, socket.id, becomeHost),
    );
    this.playerToRoom.set(ident.playerId, room.code);
    socket.join(room.code);

    this.broadcastRoomState(room);
    return { ok: true, room: this.serializeRoom(room) };
  }

  quickMatch(
    socket: TypedSocket,
    difficulty: Difficulty = 'medium',
  ): { ok: true; room?: RoomState; queued?: boolean } | { ok: false; error: string } {
    const ident = this.socketToPlayer.get(socket.id);
    if (!ident) return { ok: false, error: 'Register a nickname first.' };

    this.leaveCurrentRoom(socket);
    this.cancelQuickMatch(socket);

    // 1. Check for an existing open public lobby of matching difficulty
    for (const room of this.rooms.values()) {
      if (
        !room.settings.isPrivate &&
        room.status === 'lobby' &&
        room.settings.difficulty === difficulty &&
        room.players.size < room.settings.maxPlayers
      ) {
        const joined = this.joinRoom(socket, room.code, false);
        if (joined.ok) return { ok: true, room: joined.room };
      }
    }

    // 2. Check queue for a waiting opponent
    const queue = this.quickMatchQueue.get(difficulty) ?? [];
    // Prune disconnected sockets
    const validQueue = queue.filter((sid) => this.io.sockets.sockets.has(sid) && sid !== socket.id);

    if (validQueue.length > 0) {
      const opponentSocketId = validQueue.shift()!;
      this.quickMatchQueue.set(difficulty, validQueue);
      const opponentSocket = this.io.sockets.sockets.get(opponentSocketId);

      if (opponentSocket) {
        const created = this.createRoom(opponentSocket, {
          isPrivate: false,
          difficulty,
          mode: 'words',
          wordCount: 25,
          maxPlayers: 10,
        });
        if (created.ok) {
          const joined = this.joinRoom(socket, created.room.code, false);
          if (joined.ok) {
            opponentSocket.emit('quickMatch:matched', joined.room);
            socket.emit('quickMatch:matched', joined.room);
            return { ok: true, room: joined.room };
          }
        }
      }
    }

    validQueue.push(socket.id);
    this.quickMatchQueue.set(difficulty, validQueue);
    return { ok: true, queued: true };
  }

  cancelQuickMatch(socket: TypedSocket) {
    for (const [diff, queue] of this.quickMatchQueue.entries()) {
      const next = queue.filter((id) => id !== socket.id);
      this.quickMatchQueue.set(diff, next);
    }
  }

  updateSettings(
    socket: TypedSocket,
    partial: Partial<RoomSettings>,
  ): { ok: true } | { ok: false; error: string } {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident) return { ok: false, error: 'Not in a room.' };
    if (room.hostId !== ident.playerId) {
      return { ok: false, error: 'Only the room host can change settings.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Cannot change settings during a race.' };
    }

    room.settings = {
      ...room.settings,
      ...partial,
      maxPlayers: Math.min(
        10,
        Math.max(2, partial.maxPlayers ?? room.settings.maxPlayers),
      ),
    };
    this.broadcastRoomState(room);
    return { ok: true };
  }

  setReady(socket: TypedSocket, ready: boolean) {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident || room.status !== 'lobby') return;
    const player = room.players.get(ident.playerId);
    if (!player) return;

    player.isReady = ready;
    this.broadcastRoomState(room);

    // Auto-start tournament or public quick-match rooms when >= 2 players are all ready
    if (
      (!room.settings.isPrivate || room.tournamentId) &&
      room.players.size >= 2 &&
      Array.from(room.players.values()).every((p) => p.isReady)
    ) {
      this.beginCountdown(room);
    }
  }

  startRace(socket: TypedSocket): { ok: true } | { ok: false; error: string } {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident) return { ok: false, error: 'Not in a room.' };
    if (room.hostId !== ident.playerId) {
      return { ok: false, error: 'Only the room host can start the race.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Race is already starting or in progress.' };
    }
    if (room.players.size < 1) {
      return { ok: false, error: 'At least 1 player is required.' };
    }
    const present = Array.from(room.players.values()).filter((p) => p.connected).length;
    if (room.soloStartAt && present < 2 && Date.now() < room.soloStartAt) {
      return { ok: false, error: 'Your opponent still has time to join this match.' };
    }

    this.beginCountdown(room);
    return { ok: true };
  }

  rematch(socket: TypedSocket): { ok: true } | { ok: false; error: string } {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident) return { ok: false, error: 'Not in a room.' };
    if (room.status !== 'finished') {
      return { ok: false, error: 'Race has not finished yet.' };
    }

    this.resetToLobby(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  private resetToLobby(room: InternalRoom) {
    this.clearRoomTimers(room);
    room.status = 'lobby';
    room.text = '';
    room.results = undefined;
    room.countdownEndsAt = undefined;
    room.raceStartedAt = undefined;
    room.raceDurationMs = undefined;

    for (const p of room.players.values()) {
      p.isReady = false;
      p.progress = 0;
      p.charIndex = 0;
      p.wpm = 0;
      p.rawWpm = 0;
      p.accuracy = 100;
      p.finished = false;
      p.finishTimeMs = undefined;
      p.rank = 1;
      p.flagged = false;
      p.flagReason = undefined;
      p.typedText = '';
      p.keystrokes = [];
    }
  }

  handleProgress(
    socket: TypedSocket,
    payload: { typedText: string; keystrokes: KeystrokeEvent[]; elapsedMs: number },
  ) {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident || room.status !== 'racing') return;
    const player = room.players.get(ident.playerId);
    if (!player || player.finished) return;

    const serverElapsed = Math.max(
      100,
      Date.now() - (room.raceStartedAt ?? Date.now()),
    );
    const typedText = payload.typedText.slice(0, room.text.length);
    player.typedText = typedText;
    player.keystrokes = payload.keystrokes.slice(0, 5000);

    const metrics = computeMetrics({
      targetText: room.text,
      typedText,
      elapsedMs: serverElapsed,
      keystrokes: player.keystrokes,
    });

    player.charIndex = typedText.length;
    player.progress = Math.min(
      100,
      Math.round((typedText.length / Math.max(1, room.text.length)) * 100),
    );
    player.wpm = metrics.wpm;
    player.rawWpm = metrics.rawWpm;
    player.accuracy = metrics.accuracy;
  }

  handleFinish(
    socket: TypedSocket,
    payload: { typedText: string; keystrokes: KeystrokeEvent[]; elapsedMs: number },
  ): { ok: true } | { ok: false; error: string } {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident || room.status !== 'racing') {
      return { ok: false, error: 'Race is not active.' };
    }
    const player = room.players.get(ident.playerId);
    if (!player) return { ok: false, error: 'Player not in race.' };
    if (player.finished) return { ok: true };

    const serverElapsed = Math.max(
      100,
      Date.now() - (room.raceStartedAt ?? Date.now()),
    );
    const typedText = payload.typedText.slice(0, room.text.length);
    player.typedText = typedText;
    player.keystrokes = payload.keystrokes.slice(0, 5000);

    const metrics = computeMetrics({
      targetText: room.text,
      typedText,
      elapsedMs: serverElapsed,
      keystrokes: player.keystrokes,
    });
    const validation = validateSubmission({
      targetText: room.text,
      typedText,
      elapsedMs: serverElapsed,
      keystrokes: player.keystrokes,
    });

    player.charIndex = typedText.length;
    player.progress = 100;
    player.wpm = validation.valid ? metrics.wpm : 0;
    player.rawWpm = metrics.rawWpm;
    player.accuracy = metrics.accuracy;
    player.finished = true;
    player.finishTimeMs = serverElapsed;
    player.flagged = !validation.valid;
    player.flagReason = validation.reason;

    this.recomputeLiveRanks(room);

    // Check if all connected players have finished
    const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length > 0 && connectedPlayers.every((p) => p.finished)) {
      this.finalizeRace(room);
    } else {
      // Give remaining players up to 25 seconds after the first finisher in non-time modes
      if (room.settings.mode !== 'time' && !room.raceTimeoutTimer) {
        room.raceTimeoutTimer = setTimeout(() => {
          if (room.status === 'racing') {
            this.finalizeRace(room);
          }
        }, 25_000);
      }
      this.io.to(room.code).emit('room:progressTick', {
        players: this.serializePlayers(room),
        serverTime: Date.now(),
      });
    }

    return { ok: true };
  }

  handleReaction(socket: TypedSocket, emoji: ReactionEmoji) {
    const room = this.getRoomForSocket(socket);
    const ident = this.socketToPlayer.get(socket.id);
    if (!room || !ident) return;

    const player = room.players.get(ident.playerId);
    const now = Date.now();
    if (player && now - player.lastReactionAt < REACTION_COOLDOWN_MS) {
      return;
    }
    if (player) player.lastReactionAt = now;

    this.io.to(room.code).emit('room:reaction', {
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      roomCode: room.code,
      playerId: ident.playerId,
      nickname: ident.nickname,
      emoji,
      timestamp: now,
    });
  }

  leaveCurrentRoom(socket: TypedSocket) {
    const ident = this.socketToPlayer.get(socket.id);
    if (!ident) return;
    const roomCode = this.playerToRoom.get(ident.playerId);
    if (!roomCode) return;

    const room = this.rooms.get(roomCode);
    this.playerToRoom.delete(ident.playerId);
    socket.leave(roomCode);

    if (!room) return;

    const player = room.players.get(ident.playerId);
    if (player?.disconnectTimer) clearTimeout(player.disconnectTimer);
    room.players.delete(ident.playerId);
    room.spectators.delete(ident.playerId);

    this.handleRoomOccupancyAfterRemoval(room, ident.playerId);
  }

  handleDisconnect(socket: TypedSocket) {
    this.cancelQuickMatch(socket);
    const ident = this.socketToPlayer.get(socket.id);
    this.socketToPlayer.delete(socket.id);
    if (!ident) return;

    const roomCode = this.playerToRoom.get(ident.playerId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room) return;

    // Spectators leave immediately on disconnect
    const spectator = room.spectators.get(ident.playerId);
    if (spectator) {
      if (spectator.socketId !== socket.id) return;
      room.spectators.delete(ident.playerId);
      this.playerToRoom.delete(ident.playerId);
      this.broadcastRoomState(room);
      return;
    }

    const player = room.players.get(ident.playerId);
    // After a dropped connection the player may already be back on a new one
    if (!player || player.socketId !== socket.id) return;

    // Mark disconnected and start 30s reconnect grace timer
    player.connected = false;
    player.socketId = null;
    this.broadcastRoomState(room);

    player.disconnectTimer = setTimeout(() => {
      if (!player.connected && room.players.has(ident.playerId)) {
        room.players.delete(ident.playerId);
        this.playerToRoom.delete(ident.playerId);
        this.handleRoomOccupancyAfterRemoval(room, ident.playerId);
      }
    }, RECONNECT_GRACE_MS);
  }

  private handleRoomOccupancyAfterRemoval(room: InternalRoom, removedPlayerId: string) {
    if (room.players.size === 0) {
      // The bracket still points to this room, so its players must be able to come back
      const matchPending = Boolean(room.tournamentId) && !room.results?.length;
      if (room.spectators.size === 0 && !matchPending) {
        this.clearRoomTimers(room);
        this.rooms.delete(room.code);
        return;
      }
      // Nobody is left to finish a race that was starting or running
      if (room.status !== 'finished') this.resetToLobby(room);
    }

    // Reassign host if host left
    if (room.hostId === removedPlayerId) {
      const nextHost =
        Array.from(room.players.values()).find((p) => p.connected) ??
        Array.from(room.players.values())[0];
      if (nextHost) {
        room.hostId = nextHost.playerId;
        for (const p of room.players.values()) {
          p.isHost = p.playerId === nextHost.playerId;
        }
      }
    }

    // If racing and all remaining connected players finished, end race
    if (room.status === 'racing') {
      const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
      if (connectedPlayers.length === 0 || connectedPlayers.every((p) => p.finished)) {
        this.finalizeRace(room);
        return;
      }
    }

    this.broadcastRoomState(room);
  }

  private beginCountdown(room: InternalRoom) {
    this.clearRoomTimers(room);
    room.status = 'countdown';
    room.text = this.generateTextForRoom(room.settings);
    const now = Date.now();
    room.countdownEndsAt = now + COUNTDOWN_MS;

    for (const p of room.players.values()) {
      p.progress = 0;
      p.charIndex = 0;
      p.wpm = 0;
      p.rawWpm = 0;
      p.accuracy = 100;
      p.finished = false;
      p.finishTimeMs = undefined;
      p.flagged = false;
      p.flagReason = undefined;
      p.typedText = '';
      p.keystrokes = [];
    }

    this.broadcastRoomState(room);
    this.io.to(room.code).emit('room:countdown', {
      endsAt: room.countdownEndsAt,
      serverTime: now,
    });

    room.countdownTimer = setTimeout(() => {
      this.startActiveRace(room);
    }, COUNTDOWN_MS);
  }

  private startActiveRace(room: InternalRoom) {
    if (!this.rooms.has(room.code)) return;
    room.status = 'racing';
    room.raceStartedAt = Date.now();
    room.raceDurationMs =
      room.settings.mode === 'time' ? room.settings.duration * 1000 : undefined;

    this.io.to(room.code).emit('room:raceStart', {
      startedAt: room.raceStartedAt,
      durationMs: room.raceDurationMs,
      text: room.text,
    });
    this.broadcastRoomState(room);

    // 10 Hz live progress broadcast
    room.progressInterval = setInterval(() => {
      if (room.status !== 'racing') return;
      this.recomputeLiveRanks(room);
      this.io.to(room.code).emit('room:progressTick', {
        players: this.serializePlayers(room),
        serverTime: Date.now(),
      });
    }, 100);

    // Time-mode hard end timer
    if (room.raceDurationMs) {
      room.raceTimeoutTimer = setTimeout(() => {
        if (room.status === 'racing') {
          this.finalizeRace(room);
        }
      }, room.raceDurationMs + 300);
    }
  }

  private finalizeRace(room: InternalRoom) {
    if (room.status === 'finished') return;
    this.clearRoomTimers(room);
    room.status = 'finished';

    const now = Date.now();
    const totalRaceMs = Math.max(200, now - (room.raceStartedAt ?? now));

    // Score & validate every participant authoritatively on the server
    const scored = Array.from(room.players.values()).map((p) => {
      const elapsed = p.finishTimeMs ?? totalRaceMs;
      const metrics = computeMetrics({
        targetText: room.text,
        typedText: p.typedText,
        elapsedMs: elapsed,
        keystrokes: p.keystrokes,
      });
      const validation = validateSubmission({
        targetText: room.text,
        typedText: p.typedText,
        elapsedMs: elapsed,
        keystrokes: p.keystrokes,
      });

      const verified = validation.valid;
      return {
        player: p,
        metrics,
        verified,
        flagReason: validation.reason,
        elapsed,
      };
    });

    // Sort: verified first, then finished + highest WPM + highest accuracy
    scored.sort((a, b) => {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      if (Math.abs(b.metrics.wpm - a.metrics.wpm) > 0.05) {
        return b.metrics.wpm - a.metrics.wpm;
      }
      return b.metrics.accuracy - a.metrics.accuracy;
    });

    const results: RaceResultEntry[] = scored.map((item, idx) => {
      const rank = idx + 1;
      const xpEarned = item.verified
        ? calculateXpEarned({
            wpm: item.metrics.wpm,
            accuracy: item.metrics.accuracy,
            correctChars: item.metrics.correctChars,
            isMultiplayer: true,
            rank,
          })
        : 0;
      const certCode = generateCertificateCode();

      const keyStats = extractKeyStats(item.player.keystrokes);
      try {
        const { profile } = this.db.recordResult(
          {
            id: `mp-${now}-${item.player.playerId.slice(0, 8)}`,
            playerId: item.player.playerId,
            nickname: item.player.nickname,
            mode: room.tournamentId ? 'tournament' : 'multiplayer',
            subMode:
              room.settings.mode === 'time'
                ? `${room.settings.duration}s`
                : room.settings.mode === 'words'
                  ? `${room.settings.wordCount}w`
                  : room.settings.mode,
            difficulty: room.settings.difficulty,
            wpm: item.verified ? item.metrics.wpm : 0,
            rawWpm: item.metrics.rawWpm,
            accuracy: item.metrics.accuracy,
            consistency: item.metrics.consistency,
            correctChars: item.metrics.correctChars,
            incorrectChars: item.metrics.incorrectChars,
            durationMs: item.elapsed,
            createdAt: new Date().toISOString(),
            xpEarned,
            roomId: room.code,
            rank,
            verified: item.verified,
            flagReason: item.flagReason,
            certificateCode: certCode,
          },
          keyStats,
        );
        item.player.level = profile.level;
      } catch {
        // Never fail race broadcast on persistence issue
      }

      if (item.verified && item.metrics.wpm > 0 && item.player.socketId) {
        try {
          // Everyone in the room sees certCode, so the real code goes to its owner alone
          const issued = issueCertificate(this.db, {
            mode: room.tournamentId ? 'tournament' : 'multiplayer',
            subMode:
              room.settings.mode === 'time'
                ? `${room.settings.duration}s`
                : room.settings.mode === 'words'
                  ? `${room.settings.wordCount}w`
                  : room.settings.mode,
            wpm: item.metrics.wpm,
            rawWpm: item.metrics.rawWpm,
            accuracy: item.metrics.accuracy,
            consistency: item.metrics.consistency,
            durationMs: item.elapsed,
          });
          this.io.to(item.player.socketId).emit('race:certificate', { key: certCode, ...issued });
        } catch {
          // Never fail race broadcast on persistence issue
        }
      }

      item.player.rank = rank;
      item.player.wpm = item.verified ? item.metrics.wpm : 0;
      item.player.accuracy = item.metrics.accuracy;
      item.player.flagged = !item.verified;
      item.player.flagReason = item.flagReason;

      return {
        playerId: item.player.playerId,
        nickname: item.player.nickname,
        rank,
        wpm: item.verified ? item.metrics.wpm : 0,
        rawWpm: item.metrics.rawWpm,
        accuracy: item.metrics.accuracy,
        consistency: item.metrics.consistency,
        correctChars: item.metrics.correctChars,
        incorrectChars: item.metrics.incorrectChars,
        finishTimeMs: item.elapsed,
        finished: item.player.finished,
        verified: item.verified,
        flagReason: item.flagReason,
        xpEarned,
        certificateCode: certCode,
      };
    });

    room.results = results;
    const finalState = this.serializeRoom(room);
    this.io.to(room.code).emit('room:raceFinished', finalState);

    if (room.tournamentId && room.matchId && this.onTournamentMatchFinished) {
      this.onTournamentMatchFinished(room.tournamentId, room.matchId, results);
    }
  }

  private recomputeLiveRanks(room: InternalRoom) {
    const arr = Array.from(room.players.values());
    arr.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      }
      if (b.progress !== a.progress) return b.progress - a.progress;
      return b.wpm - a.wpm;
    });
    arr.forEach((p, idx) => {
      p.rank = idx + 1;
    });
  }

  private generateTextForRoom(settings: RoomSettings): string {
    if (settings.mode === 'time') {
      const words = settings.duration >= 60 ? 220 : 120;
      return generateWordText(words, settings.difficulty);
    }
    if (settings.mode === 'words') {
      return generateWordText(settings.wordCount, settings.difficulty);
    }
    if (settings.mode === 'quotes') {
      return pickQuote(settings.difficulty).text;
    }
    return pickCodeSnippet(settings.codeLanguage, settings.difficulty).text;
  }

  private makeInternalPlayer(
    ident: { playerId: string; nickname: string; level: number },
    socketId: string,
    isHost: boolean,
  ): InternalPlayer {
    return {
      playerId: ident.playerId,
      nickname: ident.nickname,
      isHost,
      isReady: false,
      isSpectator: false,
      connected: true,
      progress: 0,
      charIndex: 0,
      wpm: 0,
      rawWpm: 0,
      accuracy: 100,
      finished: false,
      rank: 1,
      level: ident.level,
      socketId,
      typedText: '',
      keystrokes: [],
      lastReactionAt: 0,
    };
  }

  private serializePlayers(room: InternalRoom): RoomPlayer[] {
    return Array.from(room.players.values()).map((p) => ({
      playerId: p.playerId,
      nickname: p.nickname,
      isHost: p.isHost,
      isReady: p.isReady,
      isSpectator: false,
      connected: p.connected,
      progress: p.progress,
      charIndex: p.charIndex,
      wpm: p.wpm,
      rawWpm: p.rawWpm,
      accuracy: p.accuracy,
      finished: p.finished,
      finishTimeMs: p.finishTimeMs,
      rank: p.rank,
      flagged: p.flagged,
      flagReason: p.flagReason,
      level: p.level,
    }));
  }

  private serializeRoom(room: InternalRoom): RoomState {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      settings: room.settings,
      players: this.serializePlayers(room),
      spectators: Array.from(room.spectators.values()).map((s) => ({
        playerId: s.playerId,
        nickname: s.nickname,
      })),
      text: room.text,
      countdownEndsAt: room.countdownEndsAt,
      raceStartedAt: room.raceStartedAt,
      raceDurationMs: room.raceDurationMs,
      serverTime: Date.now(),
      results: room.results,
      soloStartAt: room.soloStartAt,
      tournamentId: room.tournamentId,
      matchId: room.matchId,
    };
  }

  private broadcastRoomState(room: InternalRoom) {
    this.io.to(room.code).emit('room:state', this.serializeRoom(room));
  }

  private getRoomForSocket(socket: TypedSocket): InternalRoom | null {
    const ident = this.socketToPlayer.get(socket.id);
    if (!ident) return null;
    const code = this.playerToRoom.get(ident.playerId);
    if (!code) return null;
    return this.rooms.get(code) ?? null;
  }

  private allocateUniqueCode(): string {
    for (let i = 0; i < 30; i++) {
      const code = generateRoomCode(6);
      if (!this.rooms.has(code)) return code;
    }
    return generateRoomCode(6);
  }

  private clearRoomTimers(room: InternalRoom) {
    if (room.countdownTimer) clearTimeout(room.countdownTimer);
    if (room.progressInterval) clearInterval(room.progressInterval);
    if (room.raceTimeoutTimer) clearTimeout(room.raceTimeoutTimer);
    room.countdownTimer = undefined;
    room.progressInterval = undefined;
    room.raceTimeoutTimer = undefined;
  }

  cleanupAll() {
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
      for (const p of room.players.values()) {
        if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
      }
    }
    this.rooms.clear();
  }
}
