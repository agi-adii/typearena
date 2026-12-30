import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GhostPoint, KeystrokeEvent } from '@typearena/shared';
import { ArrowBigUpDash } from 'lucide-react';
import { useCapsLock } from '../../hooks/useCapsLock';
import { NARROW, TOUCH, useMediaQuery } from '../../hooks/useMediaQuery';
import { useSound } from '../../hooks/useSound';
import { useSettingsStore } from '../../store/useSettingsStore';

/** Always in the hidden field, so a phone keyboard has something to delete on Backspace */
const FIELD_START = '\n';

/** Phone keyboards like to swap in curly quotes, long dashes and special spaces. */
function plainChar(ch: string): string {
  if (ch === '\u2018' || ch === '\u2019') return "'";
  if (ch === '\u201c' || ch === '\u201d') return '"';
  if (ch === '\u2013' || ch === '\u2014') return '-';
  return ch === '\u00a0' ? ' ' : ch;
}

export interface TypingAreaProps {
  text: string;
  typed: string;
  isCodeMode?: boolean;
  disabled?: boolean;
  /** Can be tapped to open a phone's keyboard, but ignores what is typed until the race starts */
  waiting?: boolean;
  active: boolean;
  /** Optional ghost timeline for Personal Best racing */
  ghostPoints?: GhostPoint[] | null;
  elapsedMs?: number;
  onTypeChange: (nextTyped: string, event: KeystrokeEvent) => void;
  onStart?: () => void;
  onPasteBlocked?: () => void;
}

export const TypingArea: React.FC<TypingAreaProps> = ({
  text,
  typed,
  isCodeMode = false,
  disabled = false,
  waiting = false,
  active,
  ghostPoints,
  elapsedMs = 0,
  onTypeChange,
  onStart,
  onPasteBlocked,
}) => {
  const fontSize = useSettingsStore((s) => s.fontSize);
  const showGhostCaret = useSettingsStore((s) => s.showGhostCaret);
  const isTouch = useMediaQuery(TOUCH);
  const isNarrow = useMediaQuery(NARROW);
  const proseSize = isNarrow ? Math.min(22, fontSize) : fontSize;
  const textSize = isCodeMode ? Math.max(isNarrow ? 14 : 16, proseSize - 8) : proseSize;
  const linePx = Math.round(textSize * 1.75);
  const { playKeypress } = useSound();
  const capsLock = useCapsLock();

  const boxRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** What the hidden field held after the last change */
  const fieldRef = useRef(FIELD_START);
  const charRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const startTimeRef = useRef<number | null>(null);

  const [focused, setFocused] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [caretPos, setCaretPos] = useState({ x: 0, y: 0, h: 32 });
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number; h: number } | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);

  const resetField = () => {
    fieldRef.current = FIELD_START;
    if (inputRef.current) inputRef.current.value = FIELD_START;
  };

  // Reset startTime when typed clears
  useEffect(() => {
    if (typed.length === 0) {
      startTimeRef.current = null;
      setScrollOffset(0);
    }
  }, [typed, text]);

  // Auto-focus when enabled, except on phones: those only open their keyboard for a tap, and
  // would ignore a tap on a field that is already in focus
  useEffect(() => {
    resetField();
    if (!disabled && !isTouch) {
      inputRef.current?.focus();
    }
  }, [disabled, text, isTouch]);

  // Keep the text in sight when a phone's keyboard opens over the page
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!isTouch || !focused || !viewport) return;
    const show = () => boxRef.current?.scrollIntoView({ block: 'start' });
    viewport.addEventListener('resize', show);
    return () => viewport.removeEventListener('resize', show);
  }, [isTouch, focused]);

  // Compute smooth caret coordinates
  useLayoutEffect(() => {
    const idx = Math.min(typed.length, text.length);
    const parent = textRef.current;
    if (!parent) return;

    const targetSpan =
      charRefs.current[idx] ?? charRefs.current[Math.max(0, text.length - 1)];
    if (!targetSpan) return;

    let x = targetSpan.offsetLeft;
    const y = targetSpan.offsetTop;
    const h = targetSpan.offsetHeight || 30;
    if (idx >= text.length) {
      x += targetSpan.offsetWidth;
    }

    setCaretPos({ x, y, h });

    // Prose scrolls by whole lines so the caret stays on the second of three
    if (!isCodeMode) {
      const line = Math.round((y - (charRefs.current[0]?.offsetTop ?? 0)) / linePx);
      setScrollOffset(Math.max(0, line - 1) * linePx);
    } else if (containerRef.current) {
      const vp = containerRef.current;
      if (y - vp.scrollTop > vp.clientHeight - 70) {
        vp.scrollTop = Math.max(0, y - 90);
      } else if (y < vp.scrollTop) {
        vp.scrollTop = Math.max(0, y - 20);
      }
      // Long lines of code do not fit on a phone
      if (x < vp.scrollLeft || x - vp.scrollLeft > vp.clientWidth - 40) {
        vp.scrollLeft = Math.max(0, x - vp.clientWidth / 2);
      }
    }
  }, [typed.length, text, linePx, isCodeMode]);

  // Compute Ghost Caret position if racing Personal Best
  useLayoutEffect(() => {
    if (!showGhostCaret || !ghostPoints || ghostPoints.length === 0 || !active) {
      setGhostPos(null);
      return;
    }
    // Find interpolated index for current elapsedMs
    let ghostIdx = 0;
    for (let i = 0; i < ghostPoints.length; i++) {
      if (ghostPoints[i].t <= elapsedMs) {
        ghostIdx = ghostPoints[i].index;
      } else {
        break;
      }
    }
    const clamped = Math.min(ghostIdx, Math.max(0, text.length - 1));
    const span = charRefs.current[clamped];
    if (span) {
      setGhostPos({
        x: span.offsetLeft,
        y: span.offsetTop,
        h: span.offsetHeight || 30,
      });
    }
  }, [showGhostCaret, ghostPoints, elapsedMs, active, text.length]);

  const triggerPasteBlock = (message = 'Pasting is turned off, type it out') => {
    setWarning(message);
    onPasteBlocked?.();
    window.setTimeout(() => setWarning(null), 2400);
  };

  /** Types one character after `cur` and returns the new typed text. */
  const typeChar = (cur: string, ch: string): string => {
    if (cur.length >= text.length) return cur;
    const expected = text[cur.length];
    // Outside code, Enter only counts where a player's own text has a line break
    if (ch === '\n' && !isCodeMode && expected !== '\n') return cur;

    const now = performance.now();
    if (startTimeRef.current === null) {
      startTimeRef.current = now;
      onStart?.();
    }
    const t = Math.max(0, Math.round(now - startTimeRef.current));
    const correct = ch === expected;
    playKeypress(!correct);
    let next = cur + ch;
    onTypeChange(next, { t, expected, typed: ch, index: cur.length, correct });

    // Auto-indent after a correct line break
    if (ch === '\n' && correct) {
      while (next.length < text.length && text[next.length] === ' ') {
        const index = next.length;
        next += ' ';
        onTypeChange(next, { t: t + 15, expected: ' ', typed: ' ', index, correct: true });
      }
    }
    return next;
  };

  const eraseChar = (cur: string): string => {
    if (cur.length === 0) return cur;
    const t =
      startTimeRef.current !== null ? Math.round(performance.now() - startTimeRef.current) : 0;
    const next = cur.slice(0, -1);
    playKeypress(false);
    onTypeChange(next, {
      t,
      expected: '',
      typed: 'Backspace',
      index: next.length,
      correct: false,
    });
    return next;
  };

  /**
   * Android keyboards do not say which key was pressed, they only change the field. What was typed
   * is worked out by comparing the field with how it was before.
   */
  const handleInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    if (disabled || waiting) {
      resetField();
      return;
    }
    const field = e.currentTarget;
    const before = fieldRef.current;
    const after = field.value;
    let same = 0;
    while (same < before.length && same < after.length && before[same] === after[same]) same++;
    const removed = before.length - same;
    let added = after.slice(same);

    if (removed === 0 && added.length > 2) {
      // Many letters at once are a swipe, a suggestion or a paste
      field.value = before;
      triggerPasteBlock('Type each letter: swiping and suggestions are off');
      return;
    }

    let cur = typed;
    if (removed > 0 && added.length > 1) {
      // Autocorrect rewrote the word: keep what the player typed, and the space that set it off
      added = /\s$/.test(added) ? added.slice(-1) : '';
    } else {
      for (let i = 0; i < removed; i++) cur = eraseChar(cur);
    }
    for (const ch of added) cur = typeChar(cur, plainChar(ch));

    fieldRef.current = after;
    const composing = (e.nativeEvent as InputEvent).isComposing;
    const longEnough = !composing && after.length > 60 && /\s$/.test(after);
    if (!after.startsWith(FIELD_START) || longEnough) resetField();
  };

  const handleKeyDown = (e: React.KeyboardEvent | KeyboardEvent) => {
    if (disabled) return;

    // Still being composed by the keyboard, handleInput gets the outcome
    const native = 'nativeEvent' in e ? e.nativeEvent : e;
    if (native.isComposing || native.keyCode === 229) return;

    // Block Ctrl/Cmd+V paste
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'v' || e.key.toLowerCase() === 'x')) {
      e.preventDefault();
      triggerPasteBlock();
      return;
    }

    if (waiting) return;

    if (e.key === 'Tab') {
      if (isCodeMode) {
        e.preventDefault();
        // Insert 2 or 4 spaces matching expected indentation
        const remaining = text.slice(typed.length);
        const spaceMatch = remaining.match(/^ +/);
        const insertStr = spaceMatch ? spaceMatch[0].slice(0, 4) : '  ';
        let cur = typed;
        for (const ch of insertStr) cur = typeChar(cur, ch);
      }
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      eraseChar(typed);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      typeChar(typed, '\n');
      return;
    }

    // Printable single character
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      typeChar(typed, isTouch ? plainChar(e.key) : e.key);
    }
  };

  // Typing anywhere on the page returns to the text, as long as no other field wants the key
  useEffect(() => {
    if (disabled || focused) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el === inputRef.current || el?.matches('input, textarea, select')) return;
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' && el?.matches('button, a')) return;
      inputRef.current?.focus();
      handleKeyDown(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div
      ref={boxRef}
      className="typing-box"
      onClick={() => !disabled && inputRef.current?.focus()}
      onContextMenu={(e) => {
        e.preventDefault();
        triggerPasteBlock();
      }}
      onDrop={(e) => {
        e.preventDefault();
        triggerPasteBlock();
      }}
    >
      {/* Hidden accessible input for keyboard capture */}
      <textarea
        ref={inputRef}
        className="typing-field"
        aria-label="Typing input"
        defaultValue={FIELD_START}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onSelect={(e) => {
          // A tap must not move the cursor away from the end, where the next letter goes
          const field = e.currentTarget;
          const end = field.value.length;
          if (field.selectionStart !== end || field.selectionEnd !== end) {
            field.setSelectionRange(end, end);
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          triggerPasteBlock();
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />

      {warning && (
        <div className="typing-warning" role="alert">
          {warning}
        </div>
      )}

      <div className="caps-note" role="status">
        {capsLock && !disabled && (
          <span>
            <ArrowBigUpDash size={18} strokeWidth={1.5} aria-hidden />
            Caps Lock is on
          </span>
        )}
      </div>

      {!focused && !disabled && (
        <div className="typing-note">
          <span>
            {waiting
              ? 'Tap here to open your keyboard'
              : isTouch
                ? 'Tap here to type'
                : 'Click here or press any key to type'}
          </span>
        </div>
      )}

      <div
        ref={containerRef}
        className={`typing-viewport ${isCodeMode ? 'code-mode' : ''} ${!focused && !disabled ? 'away' : ''}`}
        style={isCodeMode ? undefined : { maxHeight: linePx * 3 }}
      >
        <div
          ref={textRef}
          className={`typing-text ${isCodeMode ? 'code-mode' : ''}`}
          style={{
            fontSize: textSize,
            lineHeight: `${linePx}px`,
            transform: !isCodeMode ? `translateY(-${scrollOffset}px)` : undefined,
          }}
        >
          {/* Smooth Primary Caret */}
          {!disabled && (
            <div
              className={`smooth-caret ${!active ? 'idle' : ''}`}
              style={{
                transform: `translate(${caretPos.x}px, ${caretPos.y}px)`,
                height: caretPos.h,
              }}
            />
          )}

          {/* Optional Ghost Caret */}
          {ghostPos && (
            <div
              className="ghost-caret"
              style={{
                transform: `translate(${ghostPos.x}px, ${ghostPos.y}px)`,
                height: ghostPos.h,
              }}
            />
          )}

          {text.split('').map((ch, idx) => {
            let statusClass = 'untyped';
            if (idx < typed.length) {
              statusClass = typed[idx] === ch ? 'correct' : 'wrong';
            }

            const displayChar =
              ch === '\n'
                ? '↵\n'
                : statusClass === 'wrong' && ch === ' '
                  ? '·'
                  : ch;

            return (
              <span
                key={idx}
                ref={(el) => {
                  charRefs.current[idx] = el;
                }}
                className={`typing-char ${statusClass}`}
              >
                {displayChar}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};
