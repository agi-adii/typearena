import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  RoomState,
  ServerToClientEvents,
  TournamentState,
} from '@typearena/shared';
import { createTypeArenaServer, type TypeArenaServerInstance } from '../src/createServer.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type RoomReply = { ok: boolean; room?: RoomState; queued?: boolean; error?: string };
type TournamentReply = { ok: boolean; tournament?: TournamentState; error?: string };

describe('Rooms and tournaments', () => {
  let server: TypeArenaServerInstance;
  let baseUrl: string;
  let playerCount = 0;
  const sockets: TestSocket[] = [];

  beforeAll(async () => {
    server = createTypeArenaServer({ dbPath: ':memory:', port: 0 });
    const { port } = await server.start(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    await server.stop();
  });

  async function newPlayer(): Promise<TestSocket> {
    const s: TestSocket = createClient(baseUrl, { transports: ['websocket'], forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.once('connect', () => resolve());
      s.once('connect_error', reject);
    });
    const n = ++playerCount;
    const res = await new Promise<{ ok: boolean }>((r) =>
      s.emit('player:register', { token: `tok-rooms-${n}`, nickname: `Racer${n}` }, r),
    );
    expect(res.ok).toBe(true);
    return s;
  }

  const create = (s: TestSocket) => new Promise<RoomReply>((r) => s.emit('room:create', {}, r));
  const join = (s: TestSocket, code: string, asSpectator = false) =>
    new Promise<RoomReply>((r) => s.emit('room:join', { code, asSpectator }, r));
  const leave = (s: TestSocket) => new Promise<{ ok: boolean }>((r) => s.emit('room:leave', r));
  const start = (s: TestSocket, tournamentId: string) =>
    new Promise<TournamentReply>((r) => s.emit('tournament:start', { tournamentId }, r));
  const joinMatch = (s: TestSocket, tournamentId: string, matchId: string) =>
    new Promise<RoomReply>((r) => s.emit('tournament:joinMatch', { tournamentId, matchId }, r));

  async function newTournament(playerTotal: number, maxPlayers: 4 | 8 | 16) {
    const players: TestSocket[] = [];
    for (let i = 0; i < playerTotal; i++) players.push(await newPlayer());
    const created = await new Promise<TournamentReply>((r) =>
      players[0].emit('tournament:create', { name: 'Cup', maxPlayers, difficulty: 'easy' }, r),
    );
    const id = created.tournament!.id;
    for (const p of players.slice(1)) {
      await new Promise<TournamentReply>((r) => p.emit('tournament:join', { tournamentId: id }, r));
    }
    return { players, id };
  }

  it.each([3, 5, 6, 9])('gives every first-round match a player with %i entrants', async (n) => {
    const { players, id } = await newTournament(n, n <= 4 ? 4 : n <= 8 ? 8 : 16);
    const { tournament } = await start(players[0], id);
    const first = tournament!.rounds[0];
    // A match with nobody in it never finishes, so the bracket would never reach a final
    expect(first.every((m) => m.playerA)).toBe(true);
    const seeded = first.flatMap((m) => [m.playerA, m.playerB]).filter(Boolean);
    expect(new Set(seeded.map((p) => p!.playerId)).size).toBe(n);
  });

  it('does not restart a tournament that is already running', async () => {
    const { players, id } = await newTournament(2, 4);
    const first = await start(players[0], id);
    const again = await start(players[0], id);
    expect(again.ok).toBe(false);
    const list = await new Promise<{ tournaments: TournamentState[] }>((r) =>
      players[0].emit('tournament:list', r),
    );
    const now = list.tournaments.find((t) => t.id === id)!;
    expect(now.rounds[0][0].roomCode).toBe(first.tournament!.rounds[0][0].roomCode);
  });

  it('keeps a match room open when its player steps out before the race', async () => {
    const { players, id } = await newTournament(2, 4);
    const { tournament } = await start(players[0], id);
    const matchId = tournament!.rounds[0][0].id;
    expect((await joinMatch(players[0], id, matchId)).ok).toBe(true);
    await leave(players[0]);
    expect((await joinMatch(players[1], id, matchId)).ok).toBe(true);
    const back = await joinMatch(players[0], id, matchId);
    expect(back.room?.players).toHaveLength(2);
    expect(back.room?.players.filter((p) => p.isHost)).toHaveLength(1);
  });

  it('lets only the two opponents race in a tournament match', async () => {
    const { players, id } = await newTournament(2, 4);
    const { tournament } = await start(players[0], id);
    const outsider = await newPlayer();
    const code = tournament!.rounds[0][0].roomCode!;
    expect((await join(outsider, code)).ok).toBe(false);
    expect((await join(outsider, code, true)).ok).toBe(true);
  });

  const startRace = (s: TestSocket) =>
    new Promise<{ ok: boolean; error?: string }>((r) => s.emit('room:start', r));

  it('gives a tournament opponent 2 minutes to join', async () => {
    const { players, id } = await newTournament(2, 4);
    const { tournament } = await start(players[0], id);
    const joined = await joinMatch(players[0], id, tournament!.rounds[0][0].id);
    const waitMs = joined.room!.soloStartAt! - Date.now();
    expect(waitMs).toBeGreaterThan(115_000);
    expect(waitMs).toBeLessThanOrEqual(120_000);
    expect((await startRace(players[0])).error).toMatch(/still has time/);
  });

  it('lets a player start a match alone once the wait is over', async () => {
    const quick = createTypeArenaServer({ dbPath: ':memory:', port: 0, opponentWaitMs: 700 });
    const { port } = await quick.start(0, '127.0.0.1');
    const usualUrl = baseUrl;
    baseUrl = `http://127.0.0.1:${port}`;
    try {
      const { players, id } = await newTournament(2, 4);
      const { tournament } = await start(players[0], id);
      await joinMatch(players[0], id, tournament!.rounds[0][0].id);
      expect((await startRace(players[0])).error).toMatch(/still has time/);
      await new Promise((r) => setTimeout(r, 800));
      expect(await startRace(players[0])).toEqual({ ok: true });
    } finally {
      baseUrl = usualUrl;
      await quick.stop();
    }
  });
  it('lets a match start at once when both opponents are there', async () => {
    const { players, id } = await newTournament(2, 4);
    const { tournament } = await start(players[0], id);
    const matchId = tournament!.rounds[0][0].id;
    await joinMatch(players[0], id, matchId);
    await joinMatch(players[1], id, matchId);
    expect((await startRace(players[0])).ok).toBe(true);
  });

  it('stops looking for an opponent once the player opens a room', async () => {
    const waiting = await newPlayer();
    const other = await newPlayer();
    const queued = await new Promise<RoomReply>((r) =>
      waiting.emit('room:quickMatch', { difficulty: 'hard' }, r),
    );
    expect(queued.queued).toBe(true);
    const own = await create(waiting);
    const res = await new Promise<RoomReply>((r) =>
      other.emit('room:quickMatch', { difficulty: 'hard' }, r),
    );
    expect(res.queued).toBe(true);
    // The room is still there for a friend to join
    expect((await join(other, own.room!.code)).ok).toBe(true);
  });

  it('keeps a player in their room when the one they try to join is full', async () => {
    const host = await newPlayer();
    const guest = await newPlayer();
    const third = await newPlayer();
    const full = (await create(host)).room!.code;
    await new Promise((r) => host.emit('room:updateSettings', { settings: { maxPlayers: 2 } }, r));
    await join(guest, full);
    const own = (await create(third)).room!.code;
    expect((await join(third, full)).ok).toBe(false);
    expect((await join(host, own)).ok).toBe(true);
  });

  it('keeps a room working when its only spectator joins the race', async () => {
    const host = await newPlayer();
    const watcher = await newPlayer();
    const { code } = (await create(host)).room!;
    await join(watcher, code, true);
    await leave(host);
    expect((await join(watcher, code)).ok).toBe(true);
    expect((await join(host, code)).ok).toBe(true);
  });
});
