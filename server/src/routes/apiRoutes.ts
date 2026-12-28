import { Router } from 'express';
import { z } from 'zod';
import {
  computeMetrics,
  validateSubmission,
  calculateXpEarned,
  generateCertificateCode,
  generateDailyChallengeText,
  type LeaderboardPeriod,
} from '@typearena/shared';
import type { TypeArenaDatabase } from '../db/database.js';
import type { RoomManager } from '../rooms/RoomManager.js';
import { hashClaim, issueCertificate, normalizeCertificateCode } from '../certificates.js';

const registerSchema = z.object({
  token: z.string().min(6).max(128),
  nickname: z.string().min(2).max(20),
});

const keystrokeSchema = z.object({
  t: z.number(),
  expected: z.string(),
  typed: z.string(),
  index: z.number(),
  correct: z.boolean(),
});

const keyStatSchema = z.object({
  key: z.string().min(1).max(2),
  attempts: z.number().int().min(0),
  errors: z.number().int().min(0),
  totalTimeMs: z.number().min(0),
});

const soloResultSchema = z.object({
  token: z.string().min(6).max(128),
  nickname: z.string().min(2).max(20),
  mode: z.enum(['time', 'words', 'quotes', 'code', 'custom', 'daily', 'practice']),
  subMode: z.string().min(1).max(40),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  targetText: z.string().min(1).max(10000),
  typedText: z.string().max(10000),
  elapsedMs: z.number().min(50).max(600_000),
  keystrokes: z.array(keystrokeSchema).max(15000),
  keyStats: z.array(keyStatSchema).optional().default([]),
});

const certificateRunSchema = soloResultSchema.pick({
  mode: true,
  subMode: true,
  targetText: true,
  typedText: true,
  elapsedMs: true,
  keystrokes: true,
});

const certificateNameSchema = z.object({
  claim: z.string().min(1).max(64),
  name: z
    .string()
    .max(200)
    .transform((s) => s.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1).max(40)),
});

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function createApiRouter(params: {
  db: TypeArenaDatabase;
  roomManager: RoomManager;
  getLanIps: () => string[];
  port: number;
  publicUrl?: string;
}): Router {
  const { db, roomManager, getLanIps, port, publicUrl } = params;
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      port,
      lanIps: getLanIps(),
      publicUrl,
      playersOnline: roomManager.getOnlineCount(),
      serverTime: Date.now(),
    });
  });

  router.post('/players/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid player registration payload.' });
      return;
    }
    const result = db.registerPlayer(parsed.data.token, parsed.data.nickname);
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    res.json({ player: result.player });
  });

  router.post('/results', (req, res) => {
    const parsed = soloResultSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid result payload.' });
      return;
    }
    const data = parsed.data;
    const reg = db.registerPlayer(data.token, data.nickname);
    if (!reg.ok) {
      res.status(409).json({ error: reg.error });
      return;
    }

    // Server-side authoritative scoring & anti-cheat check
    const metrics = computeMetrics({
      targetText: data.targetText,
      typedText: data.typedText,
      elapsedMs: data.elapsedMs,
      keystrokes: data.keystrokes,
    });
    const validation = validateSubmission({
      targetText: data.targetText,
      typedText: data.typedText,
      elapsedMs: data.elapsedMs,
      keystrokes: data.keystrokes,
    });

    const xpEarned = validation.valid
      ? calculateXpEarned({
          wpm: metrics.wpm,
          accuracy: metrics.accuracy,
          correctChars: metrics.correctChars,
          isDaily: data.mode === 'daily',
        })
      : 0;

    const certCode = generateCertificateCode();
    const record = {
      id: `solo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      playerId: data.token,
      nickname: reg.player.nickname,
      mode: data.mode,
      subMode: data.subMode,
      difficulty: data.difficulty,
      wpm: validation.valid ? metrics.wpm : 0,
      rawWpm: metrics.rawWpm,
      accuracy: metrics.accuracy,
      consistency: metrics.consistency,
      correctChars: metrics.correctChars,
      incorrectChars: metrics.incorrectChars,
      durationMs: data.elapsedMs,
      createdAt: new Date().toISOString(),
      xpEarned,
      verified: validation.valid,
      flagReason: validation.reason,
      certificateCode: certCode,
    };

    const { profile, newlyUnlocked } = db.recordResult(record, data.keyStats);
    res.json({ result: record, profile, newlyUnlocked });
  });

  router.post('/certificates', (req, res) => {
    const parsed = certificateRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid certificate request.' });
      return;
    }
    const run = parsed.data;
    const metrics = computeMetrics(run);
    const validation = validateSubmission(run);
    if (!validation.valid || metrics.wpm <= 0) {
      res.status(422).json({ error: validation.reason ?? 'There is no typing to certify.' });
      return;
    }
    res.json(
      issueCertificate(db, {
        mode: run.mode,
        subMode: run.subMode,
        wpm: metrics.wpm,
        rawWpm: metrics.rawWpm,
        accuracy: metrics.accuracy,
        consistency: metrics.consistency,
        durationMs: run.elapsedMs,
      }),
    );
  });

  router.post('/certificates/:code/name', (req, res) => {
    const parsed = certificateNameSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a name of 1 to 40 characters.' });
      return;
    }
    const code = normalizeCertificateCode(req.params.code);
    if (!code || !db.nameCertificate(code, hashClaim(parsed.data.claim), parsed.data.name)) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/certificates/:code', (req, res) => {
    const code = normalizeCertificateCode(req.params.code);
    const certificate = code ? db.getCertificate(code) : null;
    if (!certificate) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    res.json({ certificate });
  });

  router.get('/leaderboard', (req, res) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : undefined;
    const subMode =
      typeof req.query.subMode === 'string' ? req.query.subMode : undefined;
    const rawPeriod = typeof req.query.period === 'string' ? req.query.period : 'all';
    const period: LeaderboardPeriod =
      rawPeriod === 'today' || rawPeriod === 'week' ? rawPeriod : 'all';

    const entries = db.getLeaderboard({ mode, subMode, period });
    res.json({ entries });
  });

  router.get('/daily', (req, res) => {
    const dateStr = getTodayStr();
    const daily = generateDailyChallengeText(dateStr);
    const leaderboard = db.getDailyLeaderboard(dateStr);
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const mine = token ? leaderboard.find((e) => e.playerId === token) : undefined;

    res.json({
      date: dateStr,
      title: daily.title,
      difficulty: daily.difficulty,
      text: daily.text,
      myBest: mine
        ? {
            wpm: mine.wpm,
            accuracy: mine.accuracy,
            rank: mine.rank,
            createdAt: mine.createdAt,
          }
        : null,
      leaderboard,
    });
  });

  router.get('/stats/:token', (req, res) => {
    const token = req.params.token;
    const profile = db.getPlayer(token);
    const results = db.getPlayerResults(token);
    const keyStats = db.getPlayerKeyStats(token);
    res.json({ profile, results, keyStats });
  });

  return router;
}
