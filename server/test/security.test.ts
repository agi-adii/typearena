import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { io as createClient, type Socket } from 'socket.io-client';
import { createTypeArenaServer, type TypeArenaServerInstance } from '../src/createServer.js';
import { TypeArenaDatabase } from '../src/db/database.js';
import { RateLimiter, clientKey } from '../src/limits.js';
import { publicPlayerId } from '../src/players.js';

// Untyped on purpose: these tests send what a hostile visitor could send
const connect = (url: string): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const s = createClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const ask = (s: Socket, event: string, ...args: unknown[]): Promise<any> =>
  s.timeout(2000).emitWithAck(event, ...args);

describe('Safety on the open internet', () => {
  let server: TypeArenaServerInstance;
  let url: string;

  beforeAll(async () => {
    server = createTypeArenaServer({
      dbPath: ':memory:',
      port: 0,
      publicUrl: 'site.example/',
      clientIpHeader: 'x-real-ip',
    });
    url = `http://127.0.0.1:${(await server.start(0, '127.0.0.1')).port}`;
  });
  afterAll(() => server.stop());

  it('never shows a player token to other players', async () => {
    const [a, b] = await Promise.all([connect(url), connect(url)]);
    const seen: unknown[] = [];
    b.onAny((...args) => seen.push(args));
    await ask(a, 'player:register', { token: 'secret-token-aaa', nickname: 'Alpha' });
    await ask(b, 'player:register', { token: 'secret-token-bbb', nickname: 'Bravo' });
    const created = await ask(a, 'room:create', {});
    seen.push(await ask(b, 'room:join', { code: created.room.code }));
    a.emit('room:reaction', { emoji: '🔥' });
    await ask(a, 'tournament:create', { name: 'Cup', maxPlayers: 4, difficulty: 'easy' });
    await new Promise((r) => setTimeout(r, 100));

    const text = JSON.stringify(seen);
    expect(text).toContain(publicPlayerId('secret-token-aaa'));
    expect(text).toContain('tournament:update');
    expect(text).not.toContain('secret-token');

    // The public ID is no use as a login
    const c = await connect(url);
    const fake = await ask(c, 'player:register', {
      token: publicPlayerId('secret-token-aaa'),
      nickname: 'Alpha',
    });
    expect(fake.ok).toBe(false);
    [a, b, c].forEach((s) => s.disconnect());
  });

  it('refuses malformed messages and keeps running', async () => {
    const s = await connect(url);
    for (const event of ['player:register', 'room:join', 'room:updateSettings', 'race:finish']) {
      for (const bad of [null, 7, 'x', [], {}, { settings: null, code: {}, token: 1 }]) {
        expect((await ask(s, event, bad)).ok).toBe(false);
      }
    }
    s.emit('race:progress', null);
    s.emit('room:ready');
    s.emit('room:reaction', { emoji: '<script>' });
    await ask(s, 'player:register', { token: 'token-for-bad', nickname: 'BadGuy' });
    const huge = await ask(s, 'room:create', { settings: { wordCount: 1e9 } });
    expect(huge.ok).toBe(false);
    expect((await ask(s, 'room:create', {})).ok).toBe(true);
    s.disconnect();

    const res = await fetch(`${url}/api/results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{broken',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'That request was not valid.' });
  });

  it('keeps a player in the room when their old connection closes after the new one opens', async () => {
    const old = await connect(url);
    await ask(old, 'player:register', { token: 'token-reconnect', nickname: 'Comeback' });
    const { room } = await ask(old, 'room:create', {});
    const fresh = await connect(url);
    await ask(fresh, 'player:register', { token: 'token-reconnect', nickname: 'Comeback' });
    old.disconnect();
    await new Promise((r) => setTimeout(r, 100));
    const again = await ask(fresh, 'room:join', { code: room.code });
    expect(again.room.players).toHaveLength(1);
    const watcher = await connect(url);
    await ask(watcher, 'player:register', { token: 'token-watcher', nickname: 'Watcher' });
    const seen = await ask(watcher, 'room:join', { code: room.code });
    expect(seen.room.players.find((p: any) => p.nickname === 'Comeback').connected).toBe(true);
    fresh.disconnect();
    watcher.disconnect();
  });

  it('disconnects a visitor who floods the server', async () => {
    const s = await connect(url);
    const gone = new Promise((r) => s.once('disconnect', r));
    for (let i = 0; i < 450; i++) s.emit('room:cancelQuickMatch');
    expect(await gone).toBe('io server disconnect');
  });

  it('limits each visitor separately', async () => {
    const post = (ip: string) =>
      fetch(`${url}/api/players/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Real-IP': ip },
        body: '{}',
      }).then((r) => r.status);
    // In small groups, because Windows refuses a sudden burst of new connections
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push(...(await Promise.all(Array.from({ length: 25 }, () => post('203.0.113.5')))));
    }
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);
    expect(await post('203.0.113.6')).toBe(400);
  });

  it('sends visitors and QR codes to the website', async () => {
    const go = (p: string) =>
      fetch(url + p, { redirect: 'manual' }).then((r) => r.headers.get('location'));
    expect(await go('/')).toBe('https://site.example');
    expect(await go('/c/TA-ABCD-2345')).toBe('https://site.example/#/check?code=TA-ABCD-2345');
    const health = await fetch(`${url}/api/health`).then((r) => r.json());
    expect(health).toMatchObject({ publicUrl: 'https://site.example', lanIps: [] });
  });
});

describe('Helpers', () => {
  it('opens a new window after the old one ends', () => {
    const limiter = new RateLimiter(1, 1000);
    expect([limiter.allow('a', 0), limiter.allow('a', 1), limiter.allow('a', 1001)]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it('ignores a faked address header unless the host uses one', () => {
    const headers = { 'x-real-ip': '1.1.1.1' };
    expect(clientKey(headers, '::ffff:9.9.9.9', undefined)).toBe('9.9.9.9');
    expect(clientKey(headers, '::ffff:9.9.9.9', 'X-Real-IP')).toBe('1.1.1.1');
    expect(clientKey({}, '2001:db8:1:2:a:b:c:d', undefined)).toBe('2001:db8:1:2');
  });

  it('moves old saved data to private IDs without losing anything', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typearena-'));
    const file = path.join(dir, 'old.db');
    new TypeArenaDatabase(file).close();
    const old = new DatabaseSync(file);
    old.exec(`PRAGMA user_version = 0;
      INSERT INTO players (id, nickname, xp, created_at) VALUES ('old-token', 'Veteran', 42, '2026-01-01');
      INSERT INTO results VALUES ('r1','old-token','Veteran','time','30s','medium',88,90,97,80,200,2,30000,10,NULL,NULL,1,NULL,NULL,'2026-01-01T00:00:00Z');
      INSERT INTO key_stats VALUES ('old-token','e',5,1,500);`);
    old.close();

    const db = new TypeArenaDatabase(file);
    const id = publicPlayerId('old-token');
    expect(db.getPlayer('old-token')).toBeNull();
    expect(db.registerPlayer('old-token', 'Veteran')).toMatchObject({
      ok: true,
      player: { id, xp: 42, bestWpm: 88 },
    });
    expect(db.getPlayerKeyStats(id)).toHaveLength(1);
    db.close();

    new TypeArenaDatabase(file).close(); // opening again changes nothing
    const check = new DatabaseSync(file);
    expect(check.prepare('SELECT id FROM players').all()).toEqual([{ id }]);
    check.close();
    expect(fs.existsSync(`${file}.before-private-ids`)).toBe(true);
    fs.rmSync(dir, { recursive: true });
  });
});
