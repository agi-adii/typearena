import { useEffect, useState } from 'react';

/** Phones and tablets, where typing needs the on-screen keyboard. */
export const TOUCH = '(pointer: coarse)';
export const NARROW = '(max-width: 600px)';

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
