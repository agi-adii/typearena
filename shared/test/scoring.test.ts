import { describe, it, expect } from 'vitest';
import {
  calculateWpm,
  calculateRawWpm,
  calculateAccuracy,
  calculateConsistency,
  computeMetrics,
  evaluateTypedText,
  extractKeyStats,
  validateSubmission,
  generateRoomCode,
  isValidRoomCode,
  calculateXpEarned,
  getLevelFromXp,
  xpForLevel,
  evaluateNewAchievements,
  generateDailyChallengeText,
  generateWeakKeyLesson,
  type KeystrokeEvent,
} from '../src/index.js';

function simulateKeystrokes(
  target: string,
  typed: string,
  msPerChar = 120,
): KeystrokeEvent[] {
  const events: KeystrokeEvent[] = [];
  let t = 0;
  for (let i = 0; i < typed.length; i++) {
    t += msPerChar;
    const expected = target[i] ?? '';
    events.push({
      t,
      expected,
      typed: typed[i],
      index: i,
      correct: typed[i] === expected,
    });
  }
  return events;
}

describe('WPM and Raw WPM calculations', () => {
  it('computes standard WPM = (correctChars / 5) / minutes', () => {
    // 300 correct chars in 60s = 60 WPM
    expect(calculateWpm(300, 60000)).toBe(60);
    // 150 correct chars in 30s = 60 WPM
    expect(calculateWpm(150, 30000)).toBe(60);
    // 100 correct chars in 15s = 80 WPM
    expect(calculateWpm(100, 15000)).toBe(80);
  });

  it('returns 0 when elapsed time or correct chars is 0 or negative', () => {
    expect(calculateWpm(0, 30000)).toBe(0);
    expect(calculateWpm(100, 0)).toBe(0);
    expect(calculateWpm(100, -500)).toBe(0);
    expect(calculateWpm(-10, 5000)).toBe(0);
  });

  it('rounds WPM cleanly to 1 decimal place', () => {
    // 42 chars in 10s = (42/5)/(10/60) = 50.4 WPM
    expect(calculateWpm(42, 10000)).toBe(50.4);
  });

  it('computes raw WPM from total typed characters', () => {
    expect(calculateRawWpm(250, 60000)).toBe(50);
    expect(calculateRawWpm(0, 10000)).toBe(0);
  });
});

describe('Speed only counts what was really typed', () => {
  // 200 ms per character is 300 characters a minute, exactly 60 WPM
  const score = (target: string, typed: string) => {
    const keystrokes = simulateKeystrokes(target, typed, 200);
    return computeMetrics({
      targetText: target,
      typedText: typed,
      elapsedMs: keystrokes[keystrokes.length - 1].t,
      keystrokes,
    });
  };

  it('gives exactly 60 WPM for faultless typing at 60 WPM', () => {
    const text = 'the quick brown fox jumps over the lazy dog';
    const m = score(text, text);
    expect(m.wpm).toBe(60);
    expect(m.rawWpm).toBe(60);
    expect(m.timeline[m.timeline.length - 1].wpm).toBe(60);
  });

  it('gives nothing for a word with a mistake in it', () => {
    // "good " and "last" count, 9 of 14 characters
    expect(score('good word last', 'good wxrd last').wpm).toBe(38.6);
    expect(score('good word last', 'xood wxrd lasx').wpm).toBe(0);
  });

  it('counts a word that was corrected, once', () => {
    const m = computeMetrics({
      targetText: 'cat',
      typedText: 'cat',
      elapsedMs: 1000,
      keystrokes: [
        { t: 100, expected: 'c', typed: 'c', index: 0, correct: true },
        { t: 200, expected: 'a', typed: 'a', index: 1, correct: true },
        { t: 300, expected: '', typed: 'Backspace', index: 1, correct: false },
        { t: 400, expected: 'a', typed: 'a', index: 1, correct: true },
        { t: 500, expected: 't', typed: 't', index: 2, correct: true },
      ],
    });
    expect(m.wpm).toBe(36);
    expect(m.timeline[0].wpm).toBe(36);
  });

  it('leaves out the automatic indentation in code', () => {
    const target = 'if x:\n        go';
    const keystrokes: KeystrokeEvent[] = [];
    let t = 0;
    target.split('').forEach((ch, index) => {
      if (index < 6 || index > 13) t += 200;
      keystrokes.push({ t, expected: ch, typed: ch, index, correct: true });
    });
    const m = computeMetrics({ targetText: target, typedText: target, elapsedMs: t, keystrokes });
    expect(m.wpm).toBe(60);
    expect(m.rawWpm).toBe(60);
  });
});

describe('Accuracy calculations', () => {
  it('computes percentage accuracy cleanly', () => {
    expect(calculateAccuracy(95, 100)).toBe(95);
    expect(calculateAccuracy(100, 100)).toBe(100);
    expect(calculateAccuracy(2, 3)).toBe(66.7);
  });

  it('returns 100% when zero keystrokes have been recorded', () => {
    expect(calculateAccuracy(0, 0)).toBe(100);
  });

  it('clamps out-of-range inputs safely', () => {
    expect(calculateAccuracy(120, 100)).toBe(100);
    expect(calculateAccuracy(-5, 100)).toBe(0);
  });

  it('excludes Backspace from accuracy denominator in computeMetrics', () => {
    const target = 'hello world';
    const keystrokes: KeystrokeEvent[] = [
      { t: 100, expected: 'h', typed: 'h', index: 0, correct: true },
      { t: 200, expected: 'e', typed: 'x', index: 1, correct: false }, // mistake
      { t: 300, expected: '', typed: 'Backspace', index: 1, correct: false }, // backspace
      { t: 400, expected: 'e', typed: 'e', index: 1, correct: true }, // corrected
      { t: 500, expected: 'l', typed: 'l', index: 2, correct: true },
      { t: 600, expected: 'l', typed: 'l', index: 3, correct: true },
      { t: 700, expected: 'o', typed: 'o', index: 4, correct: true },
    ];
    const metrics = computeMetrics({
      targetText: target,
      typedText: 'hello',
      elapsedMs: 1000,
      keystrokes,
    });
    // 5 correct out of 6 non-backspace strokes = 83.3%
    expect(metrics.totalKeystrokes).toBe(6);
    expect(metrics.correctKeystrokes).toBe(5);
    expect(metrics.accuracy).toBe(83.3);
    expect(metrics.correctChars).toBe(5);
    expect(metrics.incorrectChars).toBe(0);
  });
});

describe('Consistency and text evaluation', () => {
  it('returns 100% consistency for perfectly steady pace', () => {
    expect(calculateConsistency([60, 60, 60, 60])).toBe(100);
  });

  it('returns lower consistency for erratic speeds', () => {
    const steady = calculateConsistency([60, 62, 58, 61]);
    const erratic = calculateConsistency([10, 120, 15, 110]);
    expect(steady).toBeGreaterThan(90);
    expect(erratic).toBeLessThan(40);
  });

  it('evaluates correct, incorrect, and extra chars', () => {
    const res = evaluateTypedText('cat', 'car!!');
    expect(res).toEqual({ correctChars: 2, incorrectChars: 1, extraChars: 2 });
  });

  it('extracts per-key stats for keyboard heatmap', () => {
    const target = 'aab';
    const typed = 'axb';
    const keystrokes = simulateKeystrokes(target, typed, 150);
    const stats = extractKeyStats(keystrokes);
    const aStat = stats.find((s) => s.key === 'a');
    const bStat = stats.find((s) => s.key === 'b');
    expect(aStat?.attempts).toBe(2);
    expect(aStat?.errors).toBe(1);
    expect(bStat?.attempts).toBe(1);
    expect(bStat?.errors).toBe(0);
  });
});

describe('Anti-cheat validation', () => {
  const sampleText =
    'the quick brown fox jumps over the lazy dog and runs away swiftly';

  it('accepts legitimate human typing', () => {
    const keystrokes = simulateKeystrokes(sampleText, sampleText, 120); // ~100 WPM
    const elapsedMs = keystrokes[keystrokes.length - 1].t;
    const res = validateSubmission({
      targetText: sampleText,
      typedText: sampleText,
      elapsedMs,
      keystrokes,
    });
    expect(res.valid).toBe(true);
  });

  it('rejects pasted text (missing keystrokes)', () => {
    const res = validateSubmission({
      targetText: sampleText,
      typedText: sampleText,
      elapsedMs: 5000,
      keystrokes: [
        { t: 100, expected: 't', typed: 't', index: 0, correct: true },
      ],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/paste|mismatch/i);
  });

  it('rejects impossible typing speed above 250 WPM', () => {
    // 65 chars in 2000ms = 390 WPM
    const keystrokes = simulateKeystrokes(sampleText, sampleText, 30);
    const res = validateSubmission({
      targetText: sampleText,
      typedText: sampleText,
      elapsedMs: 2000,
      keystrokes,
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/impossible typing speed/i);
  });

  it('rejects robotic sub-8ms keystroke bursts', () => {
    const keystrokes = simulateKeystrokes(sampleText, sampleText, 2);
    const res = validateSubmission({
      targetText: sampleText,
      typedText: sampleText,
      elapsedMs: 10000,
      keystrokes,
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/robotic/i);
  });
});

describe('Room codes, XP, achievements, and generators', () => {
  it('generates valid 6-char unambiguous room codes', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('computes monotonic XP levels and awards achievements', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBeGreaterThan(0);
    const lvl = getLevelFromXp(xpForLevel(5) + 25);
    expect(lvl.level).toBe(5);

    const xp = calculateXpEarned({
      wpm: 85,
      accuracy: 99,
      correctChars: 200,
      isMultiplayer: true,
      rank: 1,
    });
    expect(xp).toBeGreaterThan(100);

    const unlocked = evaluateNewAchievements({
      existing: [],
      wpm: 102,
      accuracy: 100,
      consistency: 90,
      mode: 'multiplayer',
      rank: 1,
      totalTests: 1,
      streakDays: 3,
      verified: true,
    });
    expect(unlocked).toContain('first_test');
    expect(unlocked).toContain('speed_100');
    expect(unlocked).toContain('acc_100');
    expect(unlocked).toContain('mp_win');
    expect(unlocked).toContain('streak_3');
  });

  it('produces deterministic daily challenge text per date', () => {
    const a = generateDailyChallengeText('2026-12-26');
    const b = generateDailyChallengeText('2026-12-26');
    const c = generateDailyChallengeText('2026-12-27');
    expect(a.text).toBe(b.text);
    expect(a.text).not.toBe(c.text);
  });

  it('generates weak-key practice lessons emphasizing high-error keys', () => {
    const lesson = generateWeakKeyLesson([
      { key: 'z', attempts: 10, errors: 6, totalTimeMs: 3000 },
      { key: 'q', attempts: 10, errors: 5, totalTimeMs: 2800 },
      { key: 'p', attempts: 10, errors: 4, totalTimeMs: 2500 },
      { key: 'e', attempts: 50, errors: 0, totalTimeMs: 4000 },
    ]);
    expect(lesson.targetKeys.slice(0, 3)).toEqual(['z', 'q', 'p']);
    expect(lesson.text.split(' ').length).toBeGreaterThanOrEqual(20);
  });
});
