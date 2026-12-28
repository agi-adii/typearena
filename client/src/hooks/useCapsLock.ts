import { useEffect, useState } from 'react';

/**
 * Whether Caps Lock is on. Browsers only reveal it along with a key press or mouse event, so
 * moving the mouse is enough to find out before the first letter is typed.
 */
export function useCapsLock(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const events = ['keydown', 'keyup', 'mousedown', 'mousemove'] as const;
    const read = (e: KeyboardEvent | MouseEvent) => {
      // Autofill sends key events without this method
      if (typeof e.getModifierState === 'function') setOn(e.getModifierState('CapsLock'));
    };
    events.forEach((name) => window.addEventListener(name, read, true));
    return () => events.forEach((name) => window.removeEventListener(name, read, true));
  }, []);
  return on;
}
