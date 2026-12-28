import type { CodeLanguage, Difficulty, KeyStat } from '../types.js';
import { EASY_WORDS, MEDIUM_WORDS, HARD_WORDS } from './words.js';
import { QUOTES } from './quotes.js';
import { CODE_SNIPPETS } from './code.js';

/**
 * Deterministic PRNG (Mulberry32) for reproducible daily challenges and seeded races.
 */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringToSeed(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function generateWordText(
  wordCount: number,
  difficulty: Difficulty,
  seed?: number,
): string {
  const pool =
    difficulty === 'easy'
      ? EASY_WORDS
      : difficulty === 'medium'
        ? [...EASY_WORDS.slice(0, 40), ...MEDIUM_WORDS]
        : [...MEDIUM_WORDS.slice(0, 40), ...HARD_WORDS];

  const rng = seed !== undefined ? createSeededRng(seed) : Math.random;
  const words: string[] = [];
  let prev = '';

  for (let i = 0; i < wordCount; i++) {
    let pick = pool[Math.floor(rng() * pool.length)];
    if (pick === prev) {
      pick = pool[(pool.indexOf(pick) + 1) % pool.length];
    }
    words.push(pick);
    prev = pick;
  }

  return words.join(' ');
}

export function pickQuote(difficulty: Difficulty, seed?: number): {
  text: string;
  author: string;
} {
  const matching = QUOTES.filter((q) => q.difficulty === difficulty);
  const list = matching.length > 0 ? matching : QUOTES;
  const rng = seed !== undefined ? createSeededRng(seed) : Math.random;
  const q = list[Math.floor(rng() * list.length)];
  return { text: q.text, author: q.author };
}

export function pickCodeSnippet(
  language: CodeLanguage,
  difficulty: Difficulty,
  seed?: number,
): { text: string; title: string } {
  const byLang = CODE_SNIPPETS.filter((s) => s.language === language);
  const exact = byLang.filter((s) => s.difficulty === difficulty);
  const list = exact.length > 0 ? exact : byLang.length > 0 ? byLang : CODE_SNIPPETS;
  const rng = seed !== undefined ? createSeededRng(seed) : Math.random;
  const s = list[Math.floor(rng() * list.length)];
  return { text: s.code, title: s.title };
}

/**
 * Generates a deterministic daily challenge passage for YYYY-MM-DD.
 */
export function generateDailyChallengeText(dateStr: string): {
  title: string;
  difficulty: Difficulty;
  text: string;
} {
  const seed = hashStringToSeed(`typearena-daily-${dateStr}`);
  const rng = createSeededRng(seed);
  const themes = [
    'Morning Sprint',
    'Precision Trial',
    'Velocity Run',
    'Rhythm Circuit',
    'Focus Gauntlet',
    'Apex Challenge',
  ];
  const title = `${themes[Math.floor(rng() * themes.length)]} — ${dateStr}`;
  const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];
  const difficulty = difficulties[Math.floor(rng() * difficulties.length)];

  // Combine a curated quote with generated words for a rich ~45-word daily test
  const quote = pickQuote(difficulty, seed ^ 0x9e3779b9);
  const extraWords = generateWordText(22, difficulty, seed ^ 0x517cc1b7);
  const text = `${quote.text} ${extraWords}.`;

  return { title, difficulty, text };
}

/**
 * Generates a targeted practice lesson focusing on the user's weakest keys.
 */
export function generateWeakKeyLesson(
  keyStats: KeyStat[],
  wordCount = 35,
): {
  targetKeys: string[];
  text: string;
  summary: string;
} {
  // Rank keys by error rate (with minimum 3 attempts), fallback to slowest keys
  const letterStats = keyStats.filter(
    (k) => /^[a-z]$/.test(k.key) && k.attempts >= 2,
  );

  const ranked = [...letterStats].sort((a, b) => {
    const errA = a.errors / a.attempts;
    const errB = b.errors / b.attempts;
    if (Math.abs(errB - errA) > 0.02) return errB - errA;
    const avgMsA = a.totalTimeMs / a.attempts;
    const avgMsB = b.totalTimeMs / b.attempts;
    return avgMsB - avgMsA;
  });

  const targetKeys =
    ranked.length >= 3
      ? ranked.slice(0, 5).map((k) => k.key)
      : ['z', 'x', 'q', 'p', 'v']; // sensible default drill if no history yet

  const allWords = [...EASY_WORDS, ...MEDIUM_WORDS, ...HARD_WORDS];
  const scored = allWords
    .map((word) => {
      let score = 0;
      for (const ch of word) {
        if (targetKeys.includes(ch)) score += 2;
      }
      return { word, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  const topPool = scored.slice(0, Math.min(60, scored.length)).map((s) => s.word);
  const fallbackPool = topPool.length > 0 ? topPool : MEDIUM_WORDS;

  const chosen: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    const pick = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
    chosen.push(pick);
  }

  const keyLabel = targetKeys.map((k) => k.toUpperCase()).join(', ');
  const summary =
    ranked.length >= 3
      ? `Targeted drill for your weakest keys: ${keyLabel}`
      : `Starter dexterity drill focusing on tricky keys: ${keyLabel}`;

  return {
    targetKeys,
    text: chosen.join(' '),
    summary,
  };
}
