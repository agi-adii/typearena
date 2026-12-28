import { useEffect, useState } from 'react';
import { api } from './api';
import { useSettingsStore } from '../store/useSettingsStore';

/**
 * Address other people's phones can open. "localhost" only works on this computer, so the
 * server is asked for its public address, or failing that its address on the local network.
 */
export async function getShareBase(serverUrl: string): Promise<string | null> {
  try {
    const health = await api.health(serverUrl);
    if (health.publicUrl) return health.publicUrl;
    const url = new URL(serverUrl);
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return url.origin;
    const ip = health.lanIps?.[0];
    return ip ? `${url.protocol}//${ip}${url.port ? `:${url.port}` : ''}` : null;
  } catch {
    return null;
  }
}

/** Short, because every extra character makes the QR code finer and harder to scan. */
export function verifyUrl(base: string | null, code: string | null | undefined): string | null {
  return base && code ? `${base}/c/${code}` : null;
}

export function useShareBase(): [string | null, () => Promise<string | null>] {
  const serverUrl = useSettingsStore((s) => s.serverUrl);
  const [base, setBase] = useState<string | null>(null);
  const refresh = async () => {
    const next = await getShareBase(serverUrl);
    setBase(next);
    return next;
  };
  useEffect(() => {
    let stale = false;
    getShareBase(serverUrl).then((next) => {
      if (!stale) setBase(next);
    });
    return () => {
      stale = true;
    };
  }, [serverUrl]);
  return [base, refresh];
}
