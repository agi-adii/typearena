import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GhostPoint, KeystrokeEvent } from '@typearena/shared';
import { ArrowBigUpDash } from 'lucide-react';
import { useCapsLock } from '../../hooks/useCapsLock';
import { useSound } from '../../hooks/useSound';
import { useSettingsStore } from '../../store/useSettingsStore';

export interface TypingAreaProps {
  text: string;
  typed: string;
  isCodeMode?: boolean;
  disabled?: boolean;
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
  active,
  ghostPoints,
  elapsedMs = 0,
  onTypeChange,
  onStart,
  onPasteBlocked,
}) => {
  const fontSize = useSettingsStore((s) => s.fontSize);
  const showGhostCaret = useSettingsStore((s) => s.showGhostCaret);
  const textSize = isCodeMode ? Math.max(16, fontSize - 8) : fontSize;
  const linePx = Math.round(textSize * 1.75);
  const { playKeypress } = useSound();
  const capsLock = useCapsLock();

  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const charRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const startTimeRef = useRef<number | null>(null);

  const [focused, setFocused] = useState(false);
  const [pasteWarning, setPasteWarning] = useState(false);
  const [caretPos, setCaretPos] = useState({ x: 0, y: 0, h: 32 });
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number; h: number } | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);

  // Reset startTime when typed clears
  useEffect(() => {
    if (typed.length === 0) {
      startTimeRef.current = null;
      setScrollOffset(0);
    }
  }, [typed, text]);

  // Auto-focus when enabled
  useEffect(() => {
    if (!disabled) {
      inputRef.current?.focus();
    }
  }, [disabled, text]);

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

  const triggerPasteBlock = () => {
    setPasteWarning(true);
    onPasteBlocked?.();
    window.setTimeout(() => setPasteWarning(false), 2400);
  };

  const handleKeyDown = (e: React.KeyboardEvent | KeyboardEvent) => {
    if (disabled) return;

    // Block Ctrl/Cmd+V paste
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'v' || e.key.toLowerCase() === 'x')) {
      e.preventDefault();
      triggerPasteBlock();
      return;
    }

    if (e.key === 'Tab') {
      if (isCodeMode) {
        e.preventDefault();
        // Insert 2 or 4 spaces matching expected indentation
        const remaining = text.slice(typed.length);
        const spaceMatch = remaining.match(/^ +/);
        const insertStr = spaceMatch ? spaceMatch[0].slice(0, 4) : '  ';
        let cur = typed;
        for (const ch of insertStr) {
          if (cur.length >= text.length) break;
          const now = performance.now();
          if (startTimeRef.current === null) {
            startTimeRef.current = now;
            onStart?.();
          }
          const t = Math.max(0, Math.round(now - startTimeRef.current));
          const expected = text[cur.length] ?? '';
          const correct = ch === expected;
          playKeypress(!correct);
          const next = cur + ch;
          onTypeChange(next, {
            t,
            expected,
            typed: ch,
            index: cur.length,
            correct,
          });
          cur = next;
        }
      }
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (typed.length === 0) return;
      const now = performance.now();
      const t = startTimeRef.current !== null ? Math.round(now - startTimeRef.current) : 0;
      const next = typed.slice(0, -1);
      playKeypress(false);
      onTypeChange(next, {
        t,
        expected: '',
        typed: 'Backspace',
        index: next.length,
        correct: false,
      });
      return;
    }

    if (e.key === 'Enter') {
      if (!isCodeMode) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      if (typed.length >= text.length) return;
      const now = performance.now();
      if (startTimeRef.current === null) {
        startTimeRef.current = now;
        onStart?.();
      }
      const t = Math.max(0, Math.round(now - startTimeRef.current));
      const expected = text[typed.length] ?? '';
      const correct = '\n' === expected;
      playKeypress(!correct);

      let next = typed + '\n';
      onTypeChange(next, {
        t,
        expected,
        typed: '\n',
        index: typed.length,
        correct,
      });

      // Auto-indent in code mode when user hits Enter correctly on a newline
      if (correct) {
        let cursor = next.length;
        while (cursor < text.length && text[cursor] === ' ') {
          const indentT = Math.max(t + (cursor - next.length + 1) * 15, t + 12);
          const curStr = next + ' ';
          onTypeChange(curStr, {
            t: indentT,
            expected: ' ',
            typed: ' ',
            index: cursor,
            correct: true,
          });
          next = curStr;
          cursor++;
        }
      }
      return;
    }

    // Printable single character
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (typed.length >= text.length) return;
      const now = performance.now();
      if (startTimeRef.current === null) {
        startTimeRef.current = now;
        onStart?.();
      }
      const t = Math.max(0, Math.round(now - startTimeRef.current));
      const expected = text[typed.length] ?? '';
      const correct = e.key === expected;
      playKeypress(!correct);
      const next = typed + e.key;
      onTypeChange(next, {
        t,
        expected,
        typed: e.key,
        index: typed.length,
        correct,
      });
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
        aria-label="Typing input"
        value=""
        onChange={() => {}}
        onKeyDown={handleKeyDown}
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
        style={{
          position: 'absolute',
          opacity: 0,
          pointerEvents: 'none',
          width: 1,
          height: 1,
        }}
      />

      {pasteWarning && (
        <div className="typing-warning" role="alert">
          Pasting is turned off, type it out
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

      {!focused && !disabled && <div className="typing-note"><span>Click here or press any key to type</span></div>}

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
