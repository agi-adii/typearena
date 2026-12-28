const MODE_NAMES: Record<string, string> = {
  time: 'Time',
  words: 'Words',
  quotes: 'Quote',
  code: 'Code',
  custom: 'Your text',
  daily: 'Daily passage',
  practice: 'Practice',
  multiplayer: 'Race',
  tournament: 'Tournament',
};

const LANGUAGES: Record<string, string> = {
  javascript: 'JavaScript',
  python: 'Python',
  c: 'C',
  cpp: 'C++',
  java: 'Java',
};

/** Readable name for a stored test, e.g. ('words', '25w') is "Words, 25". */
export function testName(mode: string, subMode: string): string {
  const name = MODE_NAMES[mode] ?? mode;
  if (mode === 'custom') return name;
  if (mode === 'practice') return `${name}, ${subMode.toUpperCase()}`;
  return `${name}, ${LANGUAGES[subMode] ?? subMode.replace(/^(\d+)w$/, '$1')}`;
}
