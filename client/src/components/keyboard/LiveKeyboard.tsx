import React, { useEffect, useRef } from 'react';
import { useSettingsStore } from '../../store/useSettingsStore';
import { KEY_ROWS, keyIdFor, keyWidth } from './layout';

interface LiveKeyboardProps {
  /** The character the typist should press next */
  expected?: string;
}

/** Lights each key as it is pressed: accent when right, red when wrong. */
export const LiveKeyboard: React.FC<LiveKeyboardProps> = ({ expected }) => {
  const show = useSettingsStore((s) => s.showKeyboard);
  const rootRef = useRef<HTMLDivElement>(null);
  const expectedRef = useRef(expected);
  expectedRef.current = expected;

  useEffect(() => {
    if (!show) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const id = keyIdFor(e.key);
      const el = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-key]') ?? [])].find(
        (k) => k.dataset.key === id,
      );
      if (!el) return;
      const typed = e.key === 'Enter' ? '\n' : e.key;
      const cls = e.key === 'Backspace' || typed === expectedRef.current ? 'hit' : 'miss';
      el.classList.remove('hit', 'miss');
      el.classList.add(cls);
      window.setTimeout(() => el.classList.remove(cls), 110);
    };
    // Capture runs before the typing handler moves on to the next character
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [show]);

  if (!show) return null;

  return (
    <div className="keyboard keyboard-live" ref={rootRef} aria-hidden="true">
      {KEY_ROWS.map((row, i) => (
        <div key={i} className="keyboard-row">
          {row.map((k) => (
            <div
              key={k.id}
              data-key={k.id}
              className={`key ${k.label || k.id === ' ' ? '' : 'blank'}`}
              style={{ width: keyWidth(k.units) }}
            >
              {k.label}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
