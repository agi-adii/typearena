import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  CertificateClaim,
  ClientToServerEvents,
  KeystrokeEvent,
  RoomState,
  ServerToClientEvents,
} from '@typearena/shared';
import { createTypeArenaServer, type TypeArenaServerInstance } from '../src/createServer.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const TEXT = 'the quick brown fox jumps over the lazy dog again';

function strokes(text: string, msPerChar: number): KeystrokeEvent[] {
  return [...text].map((ch, i) => ({
    t: (i + 1) * msPerChar,
    expected: ch,
    typed: ch,
    index: i,
    correct: true,
  }));
}

describe('Certificates', () => {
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

  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${baseUrl}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const check = async (code: string) => {
    const res = await fetch(`${baseUrl}/api/certificates/${encodeURIComponent(code)}`);
    return { status: res.status, body: await res.json() };
  };
  const run = (msPerChar = 120, extra = {}) => ({
    mode: 'words',
    subMode: '10w',
    targetText: TEXT,
    typedText: TEXT,
    elapsedMs: TEXT.length * msPerChar,
    keystrokes: strokes(TEXT, msPerChar),
    ...extra,
  });

  it('records the score the server calculates, ignoring one sent by the client', async () => {
    const issued = await post('/certificates', run(120, { wpm: 240, accuracy: 100 }));
    expect(issued.status).toBe(200);
    const { code, claim } = issued.body as CertificateClaim;
    expect(code).toMatch(/^TA-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Nothing to look up until its owner puts a name on it
    expect((await check(code)).status).toBe(404);

    expect((await post(`/certificates/${code}/name`, { claim, name: '  Ananya   Rao ' })).status).toBe(200);
    const found = await check(code);
    expect(found.status).toBe(200);
    expect(found.body.certificate).toMatchObject({ code, name: 'Ananya Rao', wpm: 100, accuracy: 100 });
    expect(JSON.stringify(found.body)).not.toContain('claim');

    // Typed by hand
    expect((await check(code.toLowerCase().replace(/-/g, ' '))).status).toBe(200);
  });

  it('only lets the owner set the name', async () => {
    const { code, claim } = (await post('/certificates', run())).body as CertificateClaim;
    await post(`/certificates/${code}/name`, { claim, name: 'Real Owner' });

    const stolen = await post(`/certificates/${code}/name`, {
      claim: '00000000-0000-0000-0000-000000000000',
      name: 'Somebody Else',
    });
    expect(stolen.status).toBe(404);
    expect((await post(`/certificates/${code}/name`, { claim, name: '   ' })).status).toBe(400);
    expect((await check(code)).body.certificate.name).toBe('Real Owner');
  });

  it('refuses pasted, impossibly fast and empty runs, and unknown codes', async () => {
    expect((await post('/certificates', run(120, { keystrokes: [] }))).status).toBe(422);
    expect((await post('/certificates', run(20))).status).toBe(422);
    expect((await post('/certificates', run(120, { typedText: '', keystrokes: [] }))).status).toBe(422);
    expect((await post('/certificates', { mode: 'multiplayer' })).status).toBe(400);
    expect((await check('TA-AAAA-AAAA')).status).toBe(404);
    expect((await check('nonsense')).status).toBe(404);
  });

  it('sends a scanned QR code to the check page', async () => {
    const scan = await fetch(`${baseUrl}/c/TA-ABCD-EFGH`, { redirect: 'manual' });
    expect(scan.status).toBe(302);
    expect(scan.headers.get('location')).toBe('/#/check?code=TA-ABCD-EFGH');

    const odd = await fetch(`${baseUrl}/c/${encodeURIComponent('//evil.example')}`, { redirect: 'manual' });
    expect(odd.headers.get('location')).toBe('/#/check?code=unknown');
  });

  it('gives a race certificate only to the player who earned it', async () => {
    const connect = (token: string, nickname: string) =>
      new Promise<TestSocket>((resolve) => {
        const s: TestSocket = createClient(baseUrl, { transports: ['websocket'], forceNew: true });
        s.once('connect', () =>
          s.emit('player:register', { token, nickname }, () => resolve(s)),
        );
      });
    const host = await connect('tok-cert-host', 'CertHost');
    const guest = await connect('tok-cert-guest', 'CertGuest');

    const received: Record<string, ({ key: string } & CertificateClaim)[]> = { host: [], guest: [] };
    host.on('race:certificate', (c) => received.host.push(c));
    guest.on('race:certificate', (c) => received.guest.push(c));

    const created = await new Promise<{ room?: RoomState }>((res) =>
      host.emit('room:create', { settings: { mode: 'words', wordCount: 10, difficulty: 'easy' } }, res),
    );
    await new Promise((res) => guest.emit('room:join', { code: created.room!.code }, res));

    const finish = (s: TestSocket, msPerChar: number) =>
      new Promise<void>((resolve) =>
        s.once('room:raceStart', ({ text }) => {
          const elapsedMs = text.length * msPerChar;
          setTimeout(
            () =>
              s.emit(
                'race:finish',
                { typedText: text, keystrokes: strokes(text, msPerChar), elapsedMs },
                () => resolve(),
              ),
            elapsedMs,
          );
        }),
      );
    const done = Promise.all([finish(host, 60), finish(guest, 65)]);
    const finished = new Promise<RoomState>((res) => host.once('room:raceFinished', res));
    host.emit('room:ready', { ready: true });
    guest.emit('room:ready', { ready: true });
    await new Promise((r) => setTimeout(r, 100));
    host.emit('room:start');
    await done;
    const room = await finished;
    await new Promise((r) => setTimeout(r, 100));

    expect(received.host).toHaveLength(1);
    expect(received.guest).toHaveLength(1);
    const [mine] = received.host;
    expect(mine.key).toBe(room.results!.find((r) => r.nickname === 'CertHost')!.certificateCode);
    // Opponents see the broadcast, so it must not contain the real code or claim
    expect(JSON.stringify(room)).not.toContain(mine.code);
    expect(JSON.stringify(room)).not.toContain(mine.claim);

    await post(`/certificates/${mine.code}/name`, { claim: mine.claim, name: 'Host Name' });
    expect((await check(mine.code)).body.certificate).toMatchObject({
      name: 'Host Name',
      mode: 'multiplayer',
    });
    host.disconnect();
    guest.disconnect();
  }, 20000);
});
