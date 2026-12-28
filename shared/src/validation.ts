import type { KeystrokeEvent, ValidationResult } from './types.js';
import { calculateWpm, evaluateTypedText } from './scoring.js';

export const MAX_PLAUSIBLE_WPM = 250;
export const MIN_HUMAN_INTER_KEY_MS = 8;
export const MAX_FAST_BURST_RATIO = 0.35;

/**
 * Server-authoritative anti-cheat validator.
 * Checks for:
 * 1. Impossible sustained speed (> 250 WPM)
 * 2. Paste / teleportation (typed length far exceeding recorded keystrokes)
 * 3. Robotic sub-8ms keystroke bursts over sustained input
 * 4. Negative or non-monotonic timestamps
 * 5. Suspiciously short elapsed time for large text
 */
export function validateSubmission(params: {
  targetText: string;
  typedText: string;
  elapsedMs: number;
  keystrokes: KeystrokeEvent[];
}): ValidationResult {
  const { targetText, typedText, elapsedMs, keystrokes } = params;

  if (elapsedMs < 0) {
    return { valid: false, reason: 'Invalid negative duration.' };
  }

  if (typedText.length === 0) {
    return { valid: true };
  }

  // Check if typed text length drastically exceeds non-backspace keystrokes (paste detection)
  const charStrokes = keystrokes.filter((k) => k.typed !== 'Backspace');
  if (typedText.length > 5 && charStrokes.length < typedText.length * 0.75) {
    return {
      valid: false,
      reason: 'Pasted or injected input detected (keystroke count mismatch).',
    };
  }

  // Check timestamps are reasonable and mostly monotonic
  let nonMonotonicCount = 0;
  let inhumanFastCount = 0;
  for (let i = 1; i < keystrokes.length; i++) {
    const dt = keystrokes[i].t - keystrokes[i - 1].t;
    if (dt < -50) {
      nonMonotonicCount++;
    }
    if (dt >= 0 && dt < MIN_HUMAN_INTER_KEY_MS) {
      inhumanFastCount++;
    }
  }

  if (nonMonotonicCount > 3) {
    return {
      valid: false,
      reason: 'Tampered keystroke timestamps detected.',
    };
  }

  if (
    keystrokes.length >= 25 &&
    inhumanFastCount / (keystrokes.length - 1) > MAX_FAST_BURST_RATIO
  ) {
    return {
      valid: false,
      reason: 'Robotic keystroke cadence detected (sub-8ms bursts).',
    };
  }

  // Check sustained WPM
  const { correctChars } = evaluateTypedText(targetText, typedText);
  if (correctChars >= 15) {
    if (elapsedMs < 800) {
      return {
        valid: false,
        reason: 'Completion time impossibly short for typed length.',
      };
    }
    const wpm = calculateWpm(correctChars, elapsedMs);
    if (wpm > MAX_PLAUSIBLE_WPM) {
      return {
        valid: false,
        reason: `Impossible typing speed detected (${wpm} WPM > ${MAX_PLAUSIBLE_WPM} WPM limit).`,
      };
    }
  }

  // Check if keystroke span matches elapsed time reasonably
  if (keystrokes.length >= 10) {
    const lastTs = keystrokes[keystrokes.length - 1].t;
    if (lastTs > elapsedMs + 5000) {
      return {
        valid: false,
        reason: 'Keystroke timeline exceeds race duration.',
      };
    }
  }

  return { valid: true };
}
