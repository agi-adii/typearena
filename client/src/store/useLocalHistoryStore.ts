import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  type TestResultRecord,
  type KeyStat,
  type GhostPoint,
  getLevelFromXp,
  evaluateNewAchievements,
} from '@typearena/shared';

function getTodayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getYesterdayStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface LocalHistoryState {
  results: TestResultRecord[];
  keyStatsMap: Record<string, KeyStat>;
  xp: number;
  streakDays: number;
  lastActiveDate: string | null;
  achievements: string[];
  /** Personal best ghost recording keyed by `${mode}:${subMode}` */
  ghostBests: Record<string, { wpm: number; points: GhostPoint[] }>;
  addResult: (result: TestResultRecord) => {
    newlyUnlocked: string[];
    level: number;
    streakDays: number;
  };
  getKeyStatsList: () => KeyStat[];
  getGhostBest: (key: string) => { wpm: number; points: GhostPoint[] } | null;
  clearHistory: () => void;
}

export const useLocalHistoryStore = create<LocalHistoryState>()(
  persist(
    (set, get) => ({
      results: [],
      keyStatsMap: {},
      xp: 0,
      streakDays: 0,
      lastActiveDate: null,
      achievements: [],
      ghostBests: {},

      addResult: (result) => {
        const state = get();
        const today = getTodayStr();
        const yesterday = getYesterdayStr();

        let nextStreak = state.streakDays;
        if (state.lastActiveDate === today) {
          nextStreak = Math.max(1, state.streakDays);
        } else if (state.lastActiveDate === yesterday) {
          nextStreak = state.streakDays + 1;
        } else {
          nextStreak = 1;
        }

        const nextResults = [result, ...state.results].slice(0, 500);
        const nextXp = state.xp + (result.xpEarned || 0);
        const { level } = getLevelFromXp(nextXp);

        // Merge key stats
        const nextMap = { ...state.keyStatsMap };
        if (result.keyStats) {
          for (const ks of result.keyStats) {
            const cur = nextMap[ks.key] ?? {
              key: ks.key,
              attempts: 0,
              errors: 0,
              totalTimeMs: 0,
            };
            nextMap[ks.key] = {
              key: ks.key,
              attempts: cur.attempts + ks.attempts,
              errors: cur.errors + ks.errors,
              totalTimeMs: cur.totalTimeMs + ks.totalTimeMs,
            };
          }
        }

        // Update personal best ghost
        const nextGhosts = { ...state.ghostBests };
        if (result.verified && result.ghostData && result.ghostData.length > 2) {
          const ghostKey = `${result.mode}:${result.subMode}`;
          const prevBest = nextGhosts[ghostKey];
          if (!prevBest || result.wpm > prevBest.wpm) {
            nextGhosts[ghostKey] = {
              wpm: result.wpm,
              points: result.ghostData,
            };
          }
        }

        const newlyUnlocked = evaluateNewAchievements({
          existing: state.achievements,
          wpm: result.wpm,
          accuracy: result.accuracy,
          consistency: result.consistency,
          mode: result.mode,
          rank: result.rank,
          totalTests: nextResults.length,
          streakDays: nextStreak,
          verified: result.verified,
        });

        set({
          results: nextResults,
          keyStatsMap: nextMap,
          xp: nextXp,
          streakDays: nextStreak,
          lastActiveDate: today,
          achievements: [...state.achievements, ...newlyUnlocked],
          ghostBests: nextGhosts,
        });

        return { newlyUnlocked, level, streakDays: nextStreak };
      },

      getKeyStatsList: () => Object.values(get().keyStatsMap),

      getGhostBest: (key) => get().ghostBests[key] ?? null,

      clearHistory: () =>
        set({
          results: [],
          keyStatsMap: {},
          xp: 0,
          streakDays: 0,
          lastActiveDate: null,
          achievements: [],
          ghostBests: {},
        }),
    }),
    {
      name: 'typearena-history-v1',
    },
  ),
);
