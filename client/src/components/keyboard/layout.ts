export interface KeyDef {
  /** Unshifted character, or a name for keys that type nothing visible */
  id: string;
  label: string;
  /** Width in key units; every row adds up to 15 */
  units: number;
}

const chars = (s: string): KeyDef[] => [...s].map((c) => ({ id: c, label: c, units: 1 }));
const wide = (id: string, units: number, label = ''): KeyDef => ({ id, label, units });

export const KEY_ROWS: KeyDef[][] = [
  [...chars('`1234567890-='), wide('backspace', 2)],
  [wide('tab', 1.5), ...chars('qwertyuiop[]'), wide('\\', 1.5, '\\')],
  [wide('caps', 1.75), ...chars("asdfghjkl;'"), wide('enter', 2.25)],
  [wide('shift-left', 2.25), ...chars('zxcvbnm,./'), wide('shift-right', 2.75)],
  [wide('left', 4.25), wide(' ', 6.5), wide('right', 4.25)],
];

const SHIFTED = '~!@#$%^&*()_+{}|:"<>?';
const UNSHIFTED = "`1234567890-=[]\\;',./";

/** The id of the physical key that produces a KeyboardEvent.key value (US layout). */
export function keyIdFor(key: string): string {
  const i = SHIFTED.indexOf(key);
  return i >= 0 && key.length === 1 ? UNSHIFTED[i] : key.toLowerCase();
}

export const keyWidth = (units: number) => `calc(${units} * var(--u) - 4px)`;
