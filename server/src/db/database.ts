import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  type CertificateRecord,
  type KeyStat,
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type PlayerProfile,
  type TestResultRecord,
  evaluateNewAchievements,
  getLevelFromXp,
} from '@typearena/shared';
import { publicPlayerId } from '../players.js';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function yesterdayIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class TypeArenaDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.replaceTokensWithPublicIds(dbPath);
  }

  /** Databases made before version 1 used each player's secret token as their ID. */
  private replaceTokensWithPublicIds(dbPath: string) {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version >= 1) return;

    const players = this.db.prepare('SELECT id FROM players').all() as { id: string }[];
    const backup = `${dbPath}.before-private-ids`;
    if (players.length > 0 && dbPath !== ':memory:' && !fs.existsSync(backup)) {
      this.db.prepare('VACUUM INTO ?').run(backup);
    }

    this.db.exec('BEGIN; PRAGMA defer_foreign_keys = ON;');
    try {
      for (const { id } of players) {
        const publicId = publicPlayerId(id);
        this.db.prepare('UPDATE players SET id = ? WHERE id = ?').run(publicId, id);
        this.db.prepare('UPDATE results SET player_id = ? WHERE player_id = ?').run(publicId, id);
        this.db.prepare('UPDATE key_stats SET player_id = ? WHERE player_id = ?').run(publicId, id);
      }
      this.db.exec('PRAGMA user_version = 1; COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
        xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        streak_days INTEGER NOT NULL DEFAULT 0,
        last_active_date TEXT,
        achievements_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS results (
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL,
        nickname TEXT NOT NULL,
        mode TEXT NOT NULL,
        sub_mode TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        wpm REAL NOT NULL,
        raw_wpm REAL NOT NULL,
        accuracy REAL NOT NULL,
        consistency REAL NOT NULL,
        correct_chars INTEGER NOT NULL,
        incorrect_chars INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        xp_earned INTEGER NOT NULL DEFAULT 0,
        room_id TEXT,
        rank INTEGER,
        verified INTEGER NOT NULL DEFAULT 1,
        flag_reason TEXT,
        certificate_code TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (player_id) REFERENCES players(id)
      );

      CREATE TABLE IF NOT EXISTS key_stats (
        player_id TEXT NOT NULL,
        key_char TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0,
        total_time_ms INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (player_id, key_char),
        FOREIGN KEY (player_id) REFERENCES players(id)
      );

      CREATE TABLE IF NOT EXISTS certificates (
        code TEXT PRIMARY KEY,
        claim_hash TEXT NOT NULL,
        name TEXT,
        mode TEXT NOT NULL,
        sub_mode TEXT NOT NULL,
        wpm REAL NOT NULL,
        raw_wpm REAL NOT NULL,
        accuracy REAL NOT NULL,
        consistency REAL NOT NULL,
        duration_ms INTEGER NOT NULL,
        tested_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_results_mode_wpm ON results(mode, verified, wpm DESC);
      CREATE INDEX IF NOT EXISTS idx_results_player ON results(player_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_results_daily ON results(mode, sub_mode, verified, wpm DESC);
    `);
  }

  close() {
    this.db.close();
  }

  registerPlayer(
    token: string,
    nickname: string,
  ): { ok: true; player: PlayerProfile } | { ok: false; error: string } {
    return this.savePlayer(publicPlayerId(token), nickname);
  }

  private savePlayer(
    playerId: string,
    nickname: string,
  ): { ok: true; player: PlayerProfile } | { ok: false; error: string } {
    const cleanNick = nickname.trim();
    if (cleanNick.length < 2 || cleanNick.length > 20) {
      return { ok: false, error: 'Nickname must be 2 to 20 characters.' };
    }
    if (!/^[a-zA-Z0-9_\-. ]+$/.test(cleanNick)) {
      return {
        ok: false,
        error: 'Nickname may only contain letters, numbers, spaces, _, -, and .',
      };
    }

    const conflict = this.db
      .prepare('SELECT id FROM players WHERE nickname = ? COLLATE NOCASE AND id != ?')
      .get(cleanNick, playerId) as { id: string } | undefined;

    if (conflict) {
      return {
        ok: false,
        error: `Nickname "${cleanNick}" is already taken. Choose another unique nickname.`,
      };
    }

    const existing = this.db
      .prepare('SELECT id FROM players WHERE id = ?')
      .get(playerId) as { id: string } | undefined;

    if (existing) {
      this.db
        .prepare('UPDATE players SET nickname = ? WHERE id = ?')
        .run(cleanNick, playerId);
    } else {
      this.db
        .prepare(
          `INSERT INTO players (id, nickname, xp, level, streak_days, last_active_date, achievements_json, created_at)
           VALUES (?, ?, 0, 1, 0, NULL, '[]', ?)`,
        )
        .run(playerId, cleanNick, new Date().toISOString());
    }

    const profile = this.getPlayer(playerId)!;
    return { ok: true, player: profile };
  }

  getPlayer(playerId: string): PlayerProfile | null {
    const row = this.db
      .prepare('SELECT * FROM players WHERE id = ?')
      .get(playerId) as
      | {
          id: string;
          nickname: string;
          xp: number;
          level: number;
          streak_days: number;
          last_active_date: string | null;
          achievements_json: string;
          created_at: string;
        }
      | undefined;

    if (!row) return null;

    const agg = this.db
      .prepare(
        `SELECT
           COUNT(*) AS totalTests,
           COALESCE(MAX(CASE WHEN verified = 1 THEN wpm ELSE 0 END), 0) AS bestWpm,
           COALESCE(AVG(CASE WHEN verified = 1 THEN wpm END), 0) AS avgWpm,
           COALESCE(AVG(CASE WHEN verified = 1 THEN accuracy END), 100) AS avgAccuracy
         FROM results WHERE player_id = ?`,
      )
      .get(playerId) as {
      totalTests: number;
      bestWpm: number;
      avgWpm: number;
      avgAccuracy: number;
    };

    let achievements: string[] = [];
    try {
      achievements = JSON.parse(row.achievements_json);
    } catch {
      achievements = [];
    }

    return {
      id: row.id,
      nickname: row.nickname,
      xp: row.xp,
      level: row.level,
      streakDays: row.streak_days,
      lastActiveDate: row.last_active_date,
      totalTests: agg.totalTests,
      bestWpm: Math.round((agg.bestWpm || 0) * 10) / 10,
      avgWpm: Math.round((agg.avgWpm || 0) * 10) / 10,
      avgAccuracy: Math.round((agg.avgAccuracy || 100) * 10) / 10,
      achievements,
      createdAt: row.created_at,
    };
  }

  recordResult(
    record: TestResultRecord,
    keyStats: KeyStat[] = [],
  ): { profile: PlayerProfile; newlyUnlocked: string[] } {
    // Ensure player exists
    const existing = this.getPlayer(record.playerId);
    if (!existing) {
      this.savePlayer(record.playerId, record.nickname || 'Player');
    }

    this.db
      .prepare(
        `INSERT INTO results (
          id, player_id, nickname, mode, sub_mode, difficulty,
          wpm, raw_wpm, accuracy, consistency, correct_chars, incorrect_chars,
          duration_ms, xp_earned, room_id, rank, verified, flag_reason,
          certificate_code, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.playerId,
        record.nickname,
        record.mode,
        record.subMode,
        record.difficulty,
        record.wpm,
        record.rawWpm,
        record.accuracy,
        record.consistency,
        record.correctChars,
        record.incorrectChars,
        record.durationMs,
        record.xpEarned,
        record.roomId ?? null,
        record.rank ?? null,
        record.verified ? 1 : 0,
        record.flagReason ?? null,
        record.certificateCode ?? null,
        record.createdAt,
      );

    // Upsert per-key stats
    const upsertKey = this.db.prepare(`
      INSERT INTO key_stats (player_id, key_char, attempts, errors, total_time_ms)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(player_id, key_char) DO UPDATE SET
        attempts = attempts + excluded.attempts,
        errors = errors + excluded.errors,
        total_time_ms = total_time_ms + excluded.total_time_ms
    `);
    for (const ks of keyStats) {
      upsertKey.run(
        record.playerId,
        ks.key,
        ks.attempts,
        ks.errors,
        ks.totalTimeMs,
      );
    }

    // Update XP, level, streak, and achievements
    const current = this.getPlayer(record.playerId)!;
    const today = todayIsoDate();
    const yesterday = yesterdayIsoDate();
    let streak = current.streakDays;
    if (current.lastActiveDate === today) {
      streak = Math.max(1, streak);
    } else if (current.lastActiveDate === yesterday) {
      streak += 1;
    } else {
      streak = 1;
    }

    const nextXp = current.xp + (record.xpEarned || 0);
    const { level } = getLevelFromXp(nextXp);
    const newlyUnlocked = evaluateNewAchievements({
      existing: current.achievements,
      wpm: record.wpm,
      accuracy: record.accuracy,
      consistency: record.consistency,
      mode: record.mode,
      rank: record.rank,
      totalTests: current.totalTests,
      streakDays: streak,
      verified: record.verified,
    });
    const allAchievements = [...current.achievements, ...newlyUnlocked];

    this.db
      .prepare(
        `UPDATE players
         SET xp = ?, level = ?, streak_days = ?, last_active_date = ?, achievements_json = ?
         WHERE id = ?`,
      )
      .run(
        nextXp,
        level,
        streak,
        today,
        JSON.stringify(allAchievements),
        record.playerId,
      );

    return {
      profile: this.getPlayer(record.playerId)!,
      newlyUnlocked,
    };
  }

  getLeaderboard(params: {
    mode?: string;
    subMode?: string;
    period?: LeaderboardPeriod;
    limit?: number;
  }): LeaderboardEntry[] {
    const conditions: string[] = ['r.verified = 1'];
    const args: (string | number)[] = [];

    if (params.mode) {
      conditions.push('r.mode = ?');
      args.push(params.mode);
    }
    if (params.subMode) {
      conditions.push('r.sub_mode = ?');
      args.push(params.subMode);
    }
    let since: string | null = null;
    if (params.period === 'today') {
      // Local midnight, expressed in UTC to match stored created_at values
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      since = midnight.toISOString();
    } else if (params.period === 'week') {
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      since = weekAgo.toISOString();
    }
    if (since) {
      // Bound twice: the outer filter, then the best-result subquery
      conditions.push('r.created_at >= ?');
      args.push(since, since);
    }

    const limit = Math.min(100, Math.max(1, params.limit ?? 50));
    args.push(limit);

    // Best verified WPM per player matching filters
    const rows = this.db
      .prepare(
        `SELECT
           r.player_id AS playerId,
           p.nickname AS nickname,
           p.level AS level,
           r.wpm AS wpm,
           r.raw_wpm AS rawWpm,
           r.accuracy AS accuracy,
           r.mode AS mode,
           r.sub_mode AS subMode,
           r.created_at AS createdAt
         FROM results r
         JOIN players p ON p.id = r.player_id
         WHERE ${conditions.join(' AND ')}
           AND r.id = (
             SELECT r2.id FROM results r2
             WHERE r2.player_id = r.player_id
               AND r2.verified = 1
               ${params.mode ? 'AND r2.mode = r.mode' : ''}
               ${params.subMode ? 'AND r2.sub_mode = r.sub_mode' : ''}
               ${since ? 'AND r2.created_at >= ?' : ''}
             ORDER BY r2.wpm DESC, r2.accuracy DESC
             LIMIT 1
           )
         ORDER BY r.wpm DESC, r.accuracy DESC
         LIMIT ?`,
      )
      .all(...args) as Omit<LeaderboardEntry, 'rank'>[];

    return rows.map((row, idx) => ({
      ...row,
      rank: idx + 1,
    }));
  }

  getDailyLeaderboard(dateStr: string): LeaderboardEntry[] {
    return this.getLeaderboard({
      mode: 'daily',
      subMode: dateStr,
      period: 'all',
      limit: 50,
    });
  }

  getPlayerResults(playerId: string, limit = 50): TestResultRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM results WHERE player_id = ? ORDER BY created_at DESC LIMIT ?`,
      )
      .all(playerId, limit) as Array<{
      id: string;
      player_id: string;
      nickname: string;
      mode: TestResultRecord['mode'];
      sub_mode: string;
      difficulty: TestResultRecord['difficulty'];
      wpm: number;
      raw_wpm: number;
      accuracy: number;
      consistency: number;
      correct_chars: number;
      incorrect_chars: number;
      duration_ms: number;
      xp_earned: number;
      room_id: string | null;
      rank: number | null;
      verified: number;
      flag_reason: string | null;
      certificate_code: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      playerId: r.player_id,
      nickname: r.nickname,
      mode: r.mode,
      subMode: r.sub_mode,
      difficulty: r.difficulty,
      wpm: r.wpm,
      rawWpm: r.raw_wpm,
      accuracy: r.accuracy,
      consistency: r.consistency,
      correctChars: r.correct_chars,
      incorrectChars: r.incorrect_chars,
      durationMs: r.duration_ms,
      createdAt: r.created_at,
      xpEarned: r.xp_earned,
      roomId: r.room_id ?? undefined,
      rank: r.rank ?? undefined,
      verified: r.verified === 1,
      flagReason: r.flag_reason ?? undefined,
      certificateCode: r.certificate_code ?? undefined,
    }));
  }

  createCertificate(
    cert: Omit<CertificateRecord, 'name' | 'testedAt'> & { claimHash: string },
  ): void {
    this.db
      .prepare(
        `INSERT INTO certificates (
          code, claim_hash, mode, sub_mode, wpm, raw_wpm, accuracy, consistency,
          duration_ms, tested_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        cert.code,
        cert.claimHash,
        cert.mode,
        cert.subMode,
        cert.wpm,
        cert.rawWpm,
        cert.accuracy,
        cert.consistency,
        Math.round(cert.durationMs),
        new Date().toISOString(),
      );
  }

  /** Returns false when no certificate has this code and claim. */
  nameCertificate(code: string, claimHash: string, name: string): boolean {
    const { changes } = this.db
      .prepare('UPDATE certificates SET name = ? WHERE code = ? AND claim_hash = ?')
      .run(name, code, claimHash);
    return Number(changes) === 1;
  }

  /** Only certificates that were given a name have been issued to someone. */
  getCertificate(code: string): CertificateRecord | null {
    const row = this.db
      .prepare(
        `SELECT code, name, mode, sub_mode AS subMode, wpm, raw_wpm AS rawWpm, accuracy,
                consistency, duration_ms AS durationMs, tested_at AS testedAt
         FROM certificates WHERE code = ? AND name IS NOT NULL`,
      )
      .get(code) as unknown as CertificateRecord | undefined;
    return row ?? null;
  }

  getPlayerKeyStats(playerId: string): KeyStat[] {
    const rows = this.db
      .prepare(
        `SELECT key_char AS key, attempts, errors, total_time_ms AS totalTimeMs
         FROM key_stats WHERE player_id = ?`,
      )
      .all(playerId) as unknown as KeyStat[];
    return rows;
  }
}
