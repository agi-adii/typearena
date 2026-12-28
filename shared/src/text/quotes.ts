import type { Difficulty } from '../types.js';

export interface QuoteItem {
  id: string;
  text: string;
  author: string;
  difficulty: Difficulty;
}

export const QUOTES: QuoteItem[] = [
  {
    id: 'q1',
    text: 'Simplicity is prerequisite for reliability. Good tools stay out of your way and let clear thinking take the lead.',
    author: 'Edsger W. Dijkstra (adapted)',
    difficulty: 'easy',
  },
  {
    id: 'q2',
    text: 'We are what we repeatedly do. Excellence, then, is not an act, but a steady habit built one careful day at a time.',
    author: 'Will Durant',
    difficulty: 'easy',
  },
  {
    id: 'q3',
    text: 'The secret of getting ahead is getting started. Break complex goals into small manageable tasks and start on the first one.',
    author: 'Mark Twain',
    difficulty: 'easy',
  },
  {
    id: 'q4',
    text: 'First, solve the problem. Then, write the code. Clean design always beats clever shortcuts when software has to grow.',
    author: 'John Johnson',
    difficulty: 'easy',
  },
  {
    id: 'q5',
    text: 'Success is not final, failure is not fatal: it is the courage to continue that counts when every path feels steep.',
    author: 'Winston Churchill',
    difficulty: 'medium',
  },
  {
    id: 'q6',
    text: 'Programs must be written for people to read, and only incidentally for machines to execute across generations of hardware.',
    author: 'Harold Abelson',
    difficulty: 'medium',
  },
  {
    id: 'q7',
    text: 'Precision and rhythm matter far more than frantic speed. When your fingers stay relaxed, accuracy rises and velocity follows naturally.',
    author: 'TypeArena Training Guide',
    difficulty: 'medium',
  },
  {
    id: 'q8',
    text: 'Any fool can write code that a computer can understand. Good programmers write code that humans can read, maintain, and trust.',
    author: 'Martin Fowler',
    difficulty: 'medium',
  },
  {
    id: 'q9',
    text: 'In the midst of winter, I found there was, within me, an invincible summer; no obstacle could quietly extinguish steady resolve.',
    author: 'Albert Camus',
    difficulty: 'medium',
  },
  {
    id: 'q10',
    text: 'Optimism is an occupational hazard of programming; feedback is the treatment. Measure before assuming, and verify every boundary condition carefully.',
    author: 'Kent Beck',
    difficulty: 'hard',
  },
  {
    id: 'q11',
    text: 'Premature optimization is the root of all evil, yet we should not pass up our opportunities in that critical three percent of execution.',
    author: 'Donald Knuth',
    difficulty: 'hard',
  },
  {
    id: 'q12',
    text: 'Controlling complexity is the essence of computer programming; clear abstractions turn overwhelming systems into composable, testable pieces.',
    author: 'Brian Kernighan',
    difficulty: 'hard',
  },
  {
    id: 'q13',
    text: 'Great architecture emerges from relentless curiosity, disciplined iteration, and the humility to test assumptions against real-world evidence.',
    author: 'TypeArena Anthology',
    difficulty: 'hard',
  },
];
