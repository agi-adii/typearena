import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { TestResultRecord } from '@typearena/shared';
import { TypeArenaDatabase } from '../src/db/database.js';
import { publicPlayerId } from '../src/players.js';

const NOW = new Date(2026, 5, 15, 12, 0, 0);

function result(id: string, wpm: number, createdAt: Date): TestResultRecord {
  return {
    id,
    playerId: publicPlayerId('player-one'),
    nickname: 'PlayerOne',
    mode: 'time',
    subMode: '30s',
    difficulty: 'medium',
    wpm,
    rawWpm: wpm,
    accuracy: 98,
    consistency: 80,
    correctChars: 200,
    incorrectChars: 2,
    durationMs: 30000,
    xpEarned: 10,
    verified: true,
    createdAt: createdAt.toISOString(),
  };
}

describe('Leaderboard periods', () => {
  let db: TypeArenaDatabase;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    db = new TypeArenaDatabase(':memory:');
    db.registerPlayer('player-one', 'PlayerOne');
  });

  afterEach(() => {
    db.close();
    vi.useRealTimers();
  });

  it('ranks the best result within the period, not the all-time best', () => {
    db.recordResult(result('old', 90, new Date(2026, 4, 20, 12)));
    db.recordResult(result('this-week', 80, new Date(2026, 5, 12, 12)));
    db.recordResult(result('today', 70, new Date(2026, 5, 15, 11)));

    const wpms = (period: 'all' | 'week' | 'today', filters = {}) =>
      db.getLeaderboard({ period, ...filters }).map((e) => e.wpm);

    expect(wpms('all')).toEqual([90]);
    expect(wpms('week')).toEqual([80]);
    expect(wpms('today')).toEqual([70]);
    expect(wpms('today', { mode: 'time', subMode: '30s' })).toEqual([70]);
    expect(wpms('today', { mode: 'words' })).toEqual([]);
  });

  it('starts "today" at local midnight', () => {
    db.recordResult(result('late-yesterday', 95, new Date(2026, 5, 14, 23, 59)));
    db.recordResult(result('early-today', 60, new Date(2026, 5, 15, 0, 1)));

    expect(db.getLeaderboard({ period: 'today' }).map((e) => e.wpm)).toEqual([60]);
  });
});
