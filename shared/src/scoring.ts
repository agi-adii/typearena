import type {
  KeystrokeEvent,
  TypingMetrics,
  WpmTimelinePoint,
  KeyStat,
} from './types.js';

/**
 * Standard typing WPM formula:
 * Net WPM = (correctChars / 5) / (elapsedMs / 60000)
 * Clamped to >= 0 and rounded to 1 decimal place (or integer for display).
 */
export function calculateWpm(correctChars: number, elapsedMs: number): number {
  if (elapsedMs <= 0 || correctChars <= 0) return 0;
  const minutes = elapsedMs / 60000;
  const wpm = correctChars / 5 / minutes;
  return Math.round(wpm * 10) / 10;
}

/**
 * Raw WPM includes all typed characters (correct + incorrect + extra) before corrections.
 */
export function calculateRawWpm(totalTypedChars: number, elapsedMs: number): number {
  if (elapsedMs <= 0 || totalTypedChars <= 0) return 0;
  const minutes = elapsedMs / 60000;
  const raw = totalTypedChars / 5 / minutes;
  return Math.round(raw * 10) / 10;
}

/**
 * Accuracy = (correctKeystrokes / totalKeystrokes) * 100.
 * Backspaces are excluded from totalKeystrokes so fixing a typo doesn't double-penalize.
 * Returns 100 if no character keystrokes have been made yet.
 */
export function calculateAccuracy(
  correctKeystrokes: number,
  totalKeystrokes: number,
): number {
  if (totalKeystrokes <= 0) return 100;
  const clampedCorrect = Math.max(0, Math.min(correctKeystrokes, totalKeystrokes));
  const pct = (clampedCorrect / totalKeystrokes) * 100;
  return Math.round(pct * 10) / 10;
}

/**
 * Consistency measures stability of per-second WPM using coefficient of variation.
 * 100% means perfectly steady pace; lower values mean high variance.
 */
export function calculateConsistency(perSecondWpms: number[]): number {
  if (perSecondWpms.length <= 1) return 100;
  const mean =
    perSecondWpms.reduce((sum, v) => sum + v, 0) / perSecondWpms.length;
  if (mean <= 0) return 0;
  const variance =
    perSecondWpms.reduce((sum, v) => sum + (v - mean) ** 2, 0) /
    perSecondWpms.length;
  const stdDev = Math.sqrt(variance);
  const cv = stdDev / mean;
  const consistency = Math.max(0, Math.min(100, (1 - cv) * 100));
  return Math.round(consistency * 10) / 10;
}

/**
 * Compares final typed string against target text character-by-character.
 */
export function evaluateTypedText(
  targetText: string,
  typedText: string,
): {
  correctChars: number;
  incorrectChars: number;
  extraChars: number;
} {
  let correctChars = 0;
  let incorrectChars = 0;
  const compareLen = Math.min(targetText.length, typedText.length);
  for (let i = 0; i < compareLen; i++) {
    if (typedText[i] === targetText[i]) {
      correctChars++;
    } else {
      incorrectChars++;
    }
  }
  const extraChars = Math.max(0, typedText.length - targetText.length);
  return { correctChars, incorrectChars, extraChars };
}

/** Marks the spaces that start a line of code: the editor types those, not the player. */
function findIndentation(text: string): boolean[] {
  const marks: boolean[] = [];
  let lineStart = false;
  for (const ch of text.split('')) {
    lineStart = ch === '\n' || (lineStart && ch === ' ');
    marks.push(lineStart && ch === ' ');
  }
  return marks;
}

/**
 * Follows a player through the text and knows how many characters count towards their speed at any
 * moment. Only words without a mistake count, with the space after them, as in other typing tests.
 * The word being typed counts as long as it is right so far.
 */
class SpeedCounter {
  private steps: { done: number; word: number; ok: boolean }[] = [
    { done: 0, word: 0, ok: true },
  ];

  constructor(
    private target: string,
    private indentation: boolean[],
  ) {}

  type(ch: string) {
    const index = this.steps.length - 1;
    const { done, word, ok } = this.steps[index];
    const expected = this.target[index];
    const right = ok && ch === expected;
    if (this.indentation[index]) {
      this.steps.push({ done, word, ok });
    } else if (expected === ' ' || expected === '\n') {
      this.steps.push({ done: right ? done + word + 1 : done, word: 0, ok: true });
    } else {
      this.steps.push({ done, word: word + 1, ok: right });
    }
  }

  erase() {
    if (this.steps.length > 1) this.steps.pop();
  }

  get chars(): number {
    const { done, word, ok } = this.steps[this.steps.length - 1];
    return ok ? done + word : done;
  }
}

/** How many of the typed characters count towards WPM. */
export function countSpeedChars(targetText: string, typedText: string): number {
  const counter = new SpeedCounter(targetText, findIndentation(targetText));
  for (const ch of typedText.slice(0, targetText.length).split('')) counter.type(ch);
  return counter.chars;
}

/**
 * Builds per-second WPM timeline and full metrics from keystroke history and final text.
 * Used identically on client (preview) and server (authoritative scoring).
 */
export function computeMetrics(params: {
  targetText: string;
  typedText: string;
  elapsedMs: number;
  keystrokes: KeystrokeEvent[];
}): TypingMetrics {
  const { targetText, typedText, elapsedMs, keystrokes } = params;
  const safeElapsed = Math.max(elapsedMs, 0);

  const { correctChars, incorrectChars, extraChars } = evaluateTypedText(
    targetText,
    typedText,
  );

  // Backspace and automatic indentation are not typing
  const indentation = findIndentation(targetText);
  const charStrokes = keystrokes.filter((k) => k.typed !== 'Backspace' && !indentation[k.index]);
  const totalKeystrokes =
    charStrokes.length > 0 ? charStrokes.length : typedText.length;
  const correctKeystrokes =
    charStrokes.length > 0
      ? charStrokes.filter((k) => k.correct).length
      : correctChars;

  const wpm = calculateWpm(countSpeedChars(targetText, typedText), safeElapsed);
  const rawWpm = calculateRawWpm(
    totalKeystrokes > 0 ? totalKeystrokes : correctChars + incorrectChars + extraChars,
    safeElapsed,
  );
  const accuracy = calculateAccuracy(correctKeystrokes, totalKeystrokes);

  // Build 1-second buckets for timeline & consistency
  const totalSeconds = Math.max(1, Math.ceil(safeElapsed / 1000));
  const buckets: { correct: number; total: number; errors: number }[] =
    Array.from({ length: totalSeconds }, () => ({
      correct: 0,
      total: 0,
      errors: 0,
    }));

  for (const ks of charStrokes) {
    const secIdx = Math.min(
      totalSeconds - 1,
      Math.max(0, Math.floor(ks.t / 1000)),
    );
    buckets[secIdx].total += 1;
    if (ks.correct) {
      buckets[secIdx].correct += 1;
    } else {
      buckets[secIdx].errors += 1;
    }
  }

  // The chart replays the keys, so letters that were erased and typed again count once
  const counter = new SpeedCounter(targetText, indentation);
  let replayed = 0;
  let cumulativeTotal = 0;
  const timeline: WpmTimelinePoint[] = [];
  const intervalWpms: number[] = [];

  for (let i = 0; i < totalSeconds; i++) {
    cumulativeTotal += buckets[i].total;
    const sec = i + 1;
    while (
      replayed < keystrokes.length &&
      (sec === totalSeconds || keystrokes[replayed].t < sec * 1000)
    ) {
      const { typed } = keystrokes[replayed++];
      if (typed === 'Backspace') counter.erase();
      else counter.type(typed);
    }
    const secMs = Math.min(sec * 1000, Math.max(safeElapsed, 1000));
    const cumWpm = calculateWpm(counter.chars, secMs);
    const cumRaw = calculateRawWpm(cumulativeTotal, secMs);
    timeline.push({
      second: sec,
      wpm: cumWpm,
      rawWpm: cumRaw,
      errors: buckets[i].errors,
    });
    // Per-second instantaneous WPM for consistency
    intervalWpms.push((buckets[i].correct / 5) * 60);
  }

  const consistency =
    charStrokes.length > 5 ? calculateConsistency(intervalWpms) : 100;

  return {
    wpm,
    rawWpm,
    accuracy,
    consistency,
    correctChars,
    incorrectChars,
    extraChars,
    totalKeystrokes,
    correctKeystrokes,
    elapsedMs: safeElapsed,
    timeline,
  };
}

/**
 * Extracts per-key accuracy and latency statistics for the keyboard heatmap
 * and weak-key lesson generator.
 */
export function extractKeyStats(keystrokes: KeystrokeEvent[]): KeyStat[] {
  const map = new Map<string, KeyStat>();
  let prevTime = 0;

  for (const ks of keystrokes) {
    if (ks.typed === 'Backspace' || !ks.expected) {
      prevTime = ks.t;
      continue;
    }
    const normalizedKey = ks.expected.toLowerCase();
    // Only track printable ASCII characters for the heatmap
    if (normalizedKey.length !== 1 || normalizedKey < ' ' || normalizedKey > '~') {
      prevTime = ks.t;
      continue;
    }
    const delta = Math.max(0, Math.min(2000, ks.t - prevTime));
    prevTime = ks.t;

    const existing = map.get(normalizedKey) ?? {
      key: normalizedKey,
      attempts: 0,
      errors: 0,
      totalTimeMs: 0,
    };
    existing.attempts += 1;
    if (!ks.correct) {
      existing.errors += 1;
    }
    existing.totalTimeMs += delta;
    map.set(normalizedKey, existing);
  }

  return Array.from(map.values());
}
