import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CertificateClaim } from '@typearena/shared';
import { api, ApiError, type CertificateRun } from '../lib/api';

interface CertificateState {
  /** Certificates registered with the server, by the certificateCode stored on the local result */
  entries: Record<string, CertificateClaim>;
  setEntry: (key: string, entry: CertificateClaim) => void;
  removeEntry: (key: string) => void;
}

export const useCertificateStore = create<CertificateState>()(
  persist(
    (set) => ({
      entries: {},
      setEntry: (key, { code, claim }) =>
        set((s) => ({ entries: { ...s.entries, [key]: { code, claim } } })),
      removeEntry: (key) =>
        set((s) => {
          const { [key]: _removed, ...entries } = s.entries;
          return { entries };
        }),
    }),
    { name: 'typearena-certificates-v1' },
  ),
);

/** Runs the server has not accepted yet, kept until the page closes so they can be retried */
const waiting = new Map<string, CertificateRun>();
const sending = new Map<string, Promise<boolean>>();

function send(key: string): Promise<boolean> {
  const current = sending.get(key);
  if (current) return current;
  const run = waiting.get(key);
  if (!run) return Promise.resolve(false);

  const request = api
    .registerCertificate(run)
    .then((entry) => {
      waiting.delete(key);
      useCertificateStore.getState().setEntry(key, entry);
      return true;
    })
    .catch(() => false)
    .finally(() => sending.delete(key));
  sending.set(key, request);
  return request;
}

/** Sends a finished run to the server so its certificate can be checked later. */
export function registerRun(key: string, run: CertificateRun): void {
  waiting.set(key, run);
  void send(key);
}

/**
 * Puts a name on the server's copy of the certificate. Returns false when this run is not
 * registered; throws when it is, but the server could not be reached.
 */
export async function nameCertificate(key: string, name: string): Promise<boolean> {
  if (!useCertificateStore.getState().entries[key] && !(await send(key))) return false;
  const { code, claim } = useCertificateStore.getState().entries[key];
  try {
    await api.nameCertificate(code, claim, name);
    return true;
  } catch (err) {
    // The server no longer has it, so the code must not be printed
    if (err instanceof ApiError && err.status === 404) {
      useCertificateStore.getState().removeEntry(key);
      return false;
    }
    throw err;
  }
}
