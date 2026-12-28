import { createHash } from 'node:crypto';

/**
 * A player's token is their password and is never stored or sent to anyone. Everything other
 * players can see uses this ID, which cannot be turned back into the token.
 */
export function publicPlayerId(token: string): string {
  return createHash('sha256').update(`typearena-player:${token}`).digest('hex').slice(0, 32);
}
