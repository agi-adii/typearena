import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  RoomState,
  KeystrokeEvent,
  ReactionEvent,
} from '@typearena/shared';
import {
  createTypeArenaServer,
  type TypeArenaServerInstance,
} from '../src/createServer.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function buildHumanKeystrokes(text: string, msPerChar = 110): KeystrokeEvent[] {
  const arr: KeystrokeEvent[] = [];
  let t = 0;
  for (let i = 0; i < text.length; i++) {
    t += msPerChar;
    arr.push({
      t,
      expected: text[i],
      typed: text[i],
      index: i,
      correct: true,
    });
  }
  return arr;
}

function connectSocket(url: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const s: TestSocket = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function registerSocket(
  socket: TestSocket,
  token: string,
  nickname: string,
): Promise<{ ok: boolean; playerId?: string; error?: string }> {
  return new Promise((resolve) => {
    socket.emit('player:register', { token, nickname }, resolve);
  });
}

describe('TypeArena Server Integration Suite', () => {
  let server: TypeArenaServerInstance;
  let baseUrl: string;

  beforeAll(async () => {
    server = createTypeArenaServer({ dbPath: ':memory:', port: 0 });
    const { port } = await server.start(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server.stop();
  });

  it('enforces unique nicknames across different player tokens', async () => {
    const s1 = await connectSocket(baseUrl);
    const s2 = await connectSocket(baseUrl);

    const r1 = await registerSocket(s1, 'tok-alice-1', 'Alice');
    expect(r1.ok).toBe(true);

    const r2 = await registerSocket(s2, 'tok-bob-2', 'alice'); // case-insensitive conflict
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(/already taken/i);

    const r3 = await registerSocket(s2, 'tok-bob-2', 'Bob');
    expect(r3.ok).toBe(true);

    s1.disconnect();
    s2.disconnect();
  });

  it('runs a full private room race with spectator, reactions, anti-cheat, podium, and rematch', async () => {
    const host = await connectSocket(baseUrl);
    const guest = await connectSocket(baseUrl);
    const cheater = await connectSocket(baseUrl);
    const spectator = await connectSocket(baseUrl);

    await registerSocket(host, 'tok-host-race', 'HostPro');
    await registerSocket(guest, 'tok-guest-race', 'GuestPro');
    await registerSocket(cheater, 'tok-cheat-race', 'FastBot');
    await registerSocket(spectator, 'tok-spec-race', 'Watcher');

    // Create private room
    const created = await new Promise<{ ok: boolean; room?: RoomState }>((res) =>
      host.emit(
        'room:create',
        { settings: { mode: 'words', wordCount: 10, difficulty: 'easy', isPrivate: true } },
        res,
      ),
    );
    expect(created.ok).toBe(true);
    const code = created.room!.code;
    expect(code).toHaveLength(6);

    // Join as players and spectator
    const j1 = await new Promise<{ ok: boolean; room?: RoomState }>((res) =>
      guest.emit('room:join', { code }, res),
    );
    expect(j1.ok).toBe(true);

    const j2 = await new Promise<{ ok: boolean; room?: RoomState }>((res) =>
      cheater.emit('room:join', { code }, res),
    );
    expect(j2.ok).toBe(true);

    const jSpec = await new Promise<{ ok: boolean; room?: RoomState }>((res) =>
      spectator.emit('room:join', { code, asSpectator: true }, res),
    );
    expect(jSpec.ok).toBe(true);
    expect(jSpec.room!.spectators).toHaveLength(1);
    expect(jSpec.room!.players).toHaveLength(3);

    // Emoji reaction test
    const reactionPromise = new Promise<ReactionEvent>((res) =>
      guest.once('room:reaction', res),
    );
    host.emit('room:reaction', { emoji: '🔥' });
    const reaction = await reactionPromise;
    expect(reaction.emoji).toBe('🔥');
    expect(reaction.nickname).toBe('HostPro');

    // Ready up & Start race
    host.emit('room:ready', { ready: true });
    guest.emit('room:ready', { ready: true });
    cheater.emit('room:ready', { ready: true });

    const raceStartPromise = new Promise<{ text: string; startedAt: number }>((res) =>
      host.once('room:raceStart', res),
    );
    const finishPromise = new Promise<RoomState>((res) =>
      host.once('room:raceFinished', res),
    );

    const startRes = await new Promise<{ ok: boolean }>((res) =>
      host.emit('room:start', res),
    );
    expect(startRes.ok).toBe(true);

    const { text } = await raceStartPromise;
    expect(text.length).toBeGreaterThan(20);

    // Wait ~3.2s so legitimate 10-word finish (~40-55 chars) is realistic (~150-200 WPM, < 250 WPM limit)
    await new Promise((r) => setTimeout(r, 3200));

    // Host & Guest submit legitimate human keystrokes matching the ~3.2s window
    const hostKs = buildHumanKeystrokes(text, 60);
    const guestKs = buildHumanKeystrokes(text, 62);

    // Cheater submits pasted text with only 1 keystroke!
    cheater.emit('race:finish', {
      typedText: text,
      keystrokes: [{ t: 50, expected: text[0], typed: text[0], index: 0, correct: true }],
      elapsedMs: 3200,
    });

    host.emit('race:finish', {
      typedText: text,
      keystrokes: hostKs,
      elapsedMs: 3200,
    });

    await new Promise((r) => setTimeout(r, 150));

    guest.emit('race:finish', {
      typedText: text,
      keystrokes: guestKs,
      elapsedMs: 3350,
    });

    const finishedRoom = await finishPromise;
    expect(finishedRoom.status).toBe('finished');
    expect(finishedRoom.results).toHaveLength(3);

    const hostResult = finishedRoom.results!.find((r) => r.nickname === 'HostPro')!;
    const cheaterResult = finishedRoom.results!.find((r) => r.nickname === 'FastBot')!;
    expect(hostResult.verified).toBe(true);
    expect(hostResult.wpm).toBeGreaterThan(0);
    expect(cheaterResult.verified).toBe(false);
    expect(cheaterResult.flagReason).toMatch(/paste|mismatch/i);
    expect(cheaterResult.rank).toBe(3); // Ranked after verified players

    // Rematch resets room back to lobby with everyone still present
    const rematchStatePromise = new Promise<RoomState>((res) =>
      guest.once('room:state', res),
    );
    const remRes = await new Promise<{ ok: boolean }>((res) =>
      host.emit('room:rematch', res),
    );
    expect(remRes.ok).toBe(true);
    const lobbyAgain = await rematchStatePromise;
    expect(lobbyAgain.status).toBe('lobby');
    expect(lobbyAgain.players).toHaveLength(3);

    host.disconnect();
    guest.disconnect();
    cheater.disconnect();
    spectator.disconnect();
  }, 15000);

  it('pairs two players automatically via Quick Match and handles reconnects', async () => {
    const p1 = await connectSocket(baseUrl);
    const p2 = await connectSocket(baseUrl);

    await registerSocket(p1, 'tok-qm-1', 'QuickOne');
    await registerSocket(p2, 'tok-qm-2', 'QuickTwo');

    const matchedP1 = new Promise<RoomState>((res) => p1.once('quickMatch:matched', res));

    const q1 = await new Promise<{ ok: boolean; queued?: boolean }>((res) =>
      p1.emit('room:quickMatch', { difficulty: 'hard' }, res),
    );
    expect(q1.ok).toBe(true);
    expect(q1.queued).toBe(true);

    const q2 = await new Promise<{ ok: boolean; room?: RoomState }>((res) =>
      p2.emit('room:quickMatch', { difficulty: 'hard' }, res),
    );
    expect(q2.ok).toBe(true);
    expect(q2.room).toBeDefined();

    const room1 = await matchedP1;
    expect(room1.code).toBe(q2.room!.code);
    expect(room1.players).toHaveLength(2);

    // Simulate P2 disconnecting and reconnecting with same token
    p2.disconnect();
    await new Promise((r) => setTimeout(r, 120));

    const p2Reconnected = await connectSocket(baseUrl);
    const stateAfterReconnect = new Promise<RoomState>((res) =>
      p2Reconnected.once('room:state', res),
    );
    const regAgain = await registerSocket(p2Reconnected, 'tok-qm-2', 'QuickTwo');
    expect(regAgain.ok).toBe(true);
    const restored = await stateAfterReconnect;
    expect(restored.code).toBe(room1.code);
    expect(restored.players.find((p) => p.nickname === 'QuickTwo')?.connected).toBe(true);

    p1.disconnect();
    p2Reconnected.disconnect();
  });

  it('persists solo & daily results and serves global + daily leaderboards via REST API', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    expect(healthRes.ok).toBe(true);

    const dailyInfo = await fetch(`${baseUrl}/api/daily`).then((r) => r.json());
    expect(dailyInfo.text.length).toBeGreaterThan(20);

    const ks = buildHumanKeystrokes(dailyInfo.text, 100);
    const submitRes = await fetch(`${baseUrl}/api/results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'tok-daily-hero',
        nickname: 'DailyHero',
        mode: 'daily',
        subMode: dailyInfo.date,
        difficulty: dailyInfo.difficulty,
        targetText: dailyInfo.text,
        typedText: dailyInfo.text,
        elapsedMs: ks[ks.length - 1].t,
        keystrokes: ks,
        keyStats: [{ key: 'e', attempts: 20, errors: 1, totalTimeMs: 2000 }],
      }),
    }).then((r) => r.json());

    expect(submitRes.result.verified).toBe(true);
    expect(submitRes.result.wpm).toBeGreaterThan(50);

    const lbRes = await fetch(`${baseUrl}/api/leaderboard?period=today`).then((r) => r.json());
    expect(lbRes.entries.some((e: { nickname: string }) => e.nickname === 'DailyHero')).toBe(true);

    const dailyAfter = await fetch(`${baseUrl}/api/daily`, {
      headers: { 'X-Player-Token': 'tok-daily-hero' },
    }).then((r) => r.json());
    expect(dailyAfter.leaderboard.length).toBeGreaterThanOrEqual(1);
    expect(dailyAfter.myBest?.wpm).toBeGreaterThan(50);

    const statsRes = await fetch(`${baseUrl}/api/stats`, {
      headers: { 'X-Player-Token': 'tok-daily-hero' },
    }).then((r) => r.json());
    expect(statsRes.profile.nickname).toBe('DailyHero');
    expect(statsRes.keyStats.find((k: { key: string }) => k.key === 'e')?.attempts).toBe(20);
  });

  it('creates and starts a knockout tournament bracket', async () => {
    const t1 = await connectSocket(baseUrl);
    const t2 = await connectSocket(baseUrl);

    await registerSocket(t1, 'tok-t-1', 'ChampA');
    await registerSocket(t2, 'tok-t-2', 'ChampB');

    const created = await new Promise<{ ok: boolean; tournament?: { id: string } }>((res) =>
      t1.emit('tournament:create', { name: 'Mini Cup', maxPlayers: 4, difficulty: 'easy' }, res),
    );
    expect(created.ok).toBe(true);

    const tid = created.tournament!.id;
    const joined = await new Promise<{ ok: boolean }>((res) =>
      t2.emit('tournament:join', { tournamentId: tid }, res),
    );
    expect(joined.ok).toBe(true);

    const started = await new Promise<{
      ok: boolean;
      tournament?: { status: string; rounds: Array<Array<{ status: string; roomCode?: string }>> };
    }>((res) => t1.emit('tournament:start', { tournamentId: tid }, res));
    expect(started.ok).toBe(true);
    expect(started.tournament!.status).toBe('active');
    expect(started.tournament!.rounds[0][0].status).toBe('ready');
    expect(started.tournament!.rounds[0][0].roomCode).toHaveLength(6);

    t1.disconnect();
    t2.disconnect();
  });
});
