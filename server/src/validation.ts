import { z } from 'zod';

const difficulty = z.enum(['easy', 'medium', 'hard']);

export const tokenSchema = z.string().min(6).max(128);

export const keystrokeSchema = z.object({
  t: z.number(),
  expected: z.string().max(200),
  typed: z.string().max(200),
  index: z.number(),
  correct: z.boolean(),
});

const roomSettings = z
  .object({
    mode: z.enum(['time', 'words', 'quotes', 'code']),
    duration: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(120)]),
    wordCount: z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]),
    difficulty,
    codeLanguage: z.enum(['python', 'c', 'cpp', 'java', 'javascript']),
    maxPlayers: z.number().int().min(2).max(10),
    isPrivate: z.boolean(),
  })
  .partial();

const id = z.string().min(1).max(64);

/** What each live message must look like; anything else is refused. */
export const messages = {
  none: z.undefined(),
  register: z.object({ token: tokenSchema, nickname: z.string().max(100) }),
  createRoom: z.object({ settings: roomSettings.optional() }).optional(),
  joinRoom: z.object({ code: z.string().max(20), asSpectator: z.boolean().optional() }),
  quickMatch: z.object({ difficulty: difficulty.optional() }).optional(),
  updateSettings: z.object({ settings: roomSettings }),
  ready: z.object({ ready: z.boolean() }),
  typing: z.object({
    typedText: z.string().max(20_000),
    keystrokes: z.array(keystrokeSchema).max(15_000),
    elapsedMs: z.number(),
  }),
  reaction: z.object({ emoji: z.enum(['👏', '🔥', '😂', '😮', '💪', '🎉']) }),
  createTournament: z.object({
    name: z.string().max(200),
    maxPlayers: z.union([z.literal(4), z.literal(8), z.literal(16)]),
    difficulty,
  }),
  tournament: z.object({ tournamentId: id }),
  tournamentMatch: z.object({ tournamentId: id, matchId: id }),
};
