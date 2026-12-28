import { createHash, randomUUID } from 'node:crypto';
import {
  generateCertificateCode,
  type CertificateClaim,
  type TestResultRecord,
} from '@typearena/shared';
import type { TypeArenaDatabase } from './db/database.js';

export type CertifiedRun = Pick<
  TestResultRecord,
  'mode' | 'subMode' | 'wpm' | 'rawWpm' | 'accuracy' | 'consistency' | 'durationMs'
>;

export function hashClaim(claim: string): string {
  return createHash('sha256').update(claim).digest('hex');
}

/**
 * Stores a run the server has scored itself. The code is public and goes on the certificate;
 * the claim is a secret for the player who typed it, needed to put a name on the certificate.
 */
export function issueCertificate(db: TypeArenaDatabase, run: CertifiedRun): CertificateClaim {
  const code = generateCertificateCode();
  const claim = randomUUID();
  db.createCertificate({ ...run, code, claimHash: hashClaim(claim) });
  return { code, claim };
}

/** Accepts codes typed by hand: any case, with or without spaces, dashes and the TA prefix. */
export function normalizeCertificateCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = compact.length === 10 && compact.startsWith('TA') ? compact.slice(2) : compact;
  return body.length === 8 ? `TA-${body.slice(0, 4)}-${body.slice(4)}` : null;
}
