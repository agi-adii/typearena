import type { AchievementDef } from './types.js';

/**
 * Unambiguous 32-character alphabet (no 0/O, 1/I/L) for 6-char room codes.
 */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== 6) return false;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export function generateCertificateCode(): string {
  const part1 = generateRoomCode(4);
  const part2 = generateRoomCode(4);
  return `TA-${part1}-${part2}`;
}

/**
 * XP earned per completed test/race.
 */
export function calculateXpEarned(params: {
  wpm: number;
  accuracy: number;
  correctChars: number;
  isMultiplayer?: boolean;
  rank?: number;
  isDaily?: boolean;
}): number {
  const { wpm, accuracy, correctChars, isMultiplayer, rank, isDaily } = params;
  if (correctChars < 10) return 5;
  const base = Math.round(correctChars * 0.25 + wpm * 0.6);
  const accBonus = accuracy >= 98 ? 25 : accuracy >= 95 ? 12 : 0;
  const mpBonus = isMultiplayer ? 20 : 0;
  const rankBonus =
    isMultiplayer && rank === 1 ? 35 : isMultiplayer && rank === 2 ? 20 : isMultiplayer && rank === 3 ? 10 : 0;
  const dailyBonus = isDaily ? 40 : 0;
  return Math.max(10, base + accBonus + mpBonus + rankBonus + dailyBonus);
}

/**
 * Cumulative XP required to reach a given level (1-indexed).
 * Level 1 = 0 XP, Level 2 = 150 XP, Level 3 = 360 XP, etc.
 */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.floor(120 * (level - 1) + 30 * (level - 1) * (level - 1));
}

export function getLevelFromXp(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, xp);
  let level = 1;
  while (xpForLevel(level + 1) <= safeXp && level < 100) {
    level++;
  }
  const currentStart = xpForLevel(level);
  const nextStart = xpForLevel(level + 1);
  const span = Math.max(1, nextStart - currentStart);
  const progressPct = Math.min(100, Math.round(((safeXp - currentStart) / span) * 100));
  return {
    level,
    currentLevelXp: safeXp - currentStart,
    nextLevelXp: span,
    progressPct,
  };
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_test', name: 'First Steps', description: 'Complete your first typing test.', icon: '🚀', category: 'dedication' },
  { id: 'speed_50', name: 'Cruising Speed', description: 'Reach 50 WPM on a verified test.', icon: '⚡', category: 'speed' },
  { id: 'speed_80', name: 'Velocity', description: 'Reach 80 WPM on a verified test.', icon: '💨', category: 'speed' },
  { id: 'speed_100', name: 'Centurion', description: 'Break the 100 WPM barrier.', icon: '🏆', category: 'speed' },
  { id: 'speed_120', name: 'Supersonic', description: 'Hit 120 WPM or higher.', icon: '🔥', category: 'speed' },
  { id: 'acc_98', name: 'Sharp Shooter', description: 'Finish a test with at least 98% accuracy.', icon: '🎯', category: 'accuracy' },
  { id: 'acc_100', name: 'Flawless', description: 'Achieve 100% accuracy on a test.', icon: '💎', category: 'accuracy' },
  { id: 'consistent_85', name: 'Metronome', description: 'Finish with 85%+ typing consistency.', icon: '🎵', category: 'consistency' },
  { id: 'code_master', name: 'Code Warrior', description: 'Complete a test in Code typing mode.', icon: '💻', category: 'dedication' },
  { id: 'daily_champ', name: 'Daily Challenger', description: 'Complete a Daily Challenge.', icon: '📅', category: 'dedication' },
  { id: 'mp_first', name: 'Arena Contender', description: 'Finish your first multiplayer race.', icon: '⚔️', category: 'multiplayer' },
  { id: 'mp_win', name: 'Arena Victor', description: 'Win 1st place in a multiplayer race.', icon: '👑', category: 'multiplayer' },
  { id: 'streak_3', name: 'On a Roll', description: 'Maintain a 3-day typing streak.', icon: '🔥', category: 'dedication' },
  { id: 'streak_7', name: 'Unstoppable Week', description: 'Maintain a 7-day typing streak.', icon: '🌟', category: 'dedication' },
  { id: 'tests_25', name: 'Dedicated Typist', description: 'Complete 25 typing tests.', icon: '📚', category: 'dedication' },
];

export function evaluateNewAchievements(params: {
  existing: string[];
  wpm: number;
  accuracy: number;
  consistency: number;
  mode: string;
  rank?: number;
  totalTests: number;
  streakDays: number;
  verified: boolean;
}): string[] {
  const owned = new Set(params.existing);
  const unlocked: string[] = [];

  const grant = (id: string, condition: boolean) => {
    if (condition && !owned.has(id)) {
      owned.add(id);
      unlocked.push(id);
    }
  };

  grant('first_test', params.totalTests >= 1);
  if (params.verified) {
    grant('speed_50', params.wpm >= 50);
    grant('speed_80', params.wpm >= 80);
    grant('speed_100', params.wpm >= 100);
    grant('speed_120', params.wpm >= 120);
    grant('acc_98', params.accuracy >= 98);
    grant('acc_100', params.accuracy === 100);
    grant('consistent_85', params.consistency >= 85);
  }
  grant('code_master', params.mode === 'code');
  grant('daily_champ', params.mode === 'daily');
  grant('mp_first', params.mode === 'multiplayer' || params.mode === 'tournament');
  grant(
    'mp_win',
    (params.mode === 'multiplayer' || params.mode === 'tournament') &&
      params.rank === 1,
  );
  grant('streak_3', params.streakDays >= 3);
  grant('streak_7', params.streakDays >= 7);
  grant('tests_25', params.totalTests >= 25);

  return unlocked;
}
