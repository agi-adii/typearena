import type {
  CertificateClaim,
  CertificateRecord,
  DailyChallengeInfo,
  KeyStat,
  KeystrokeEvent,
  LeaderboardEntry,
  LeaderboardPeriod,
  PlayerProfile,
  TestResultRecord,
} from '@typearena/shared';
import { useSettingsStore } from '../store/useSettingsStore';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface CertificateRun {
  mode: string;
  subMode: string;
  targetText: string;
  typedText: string;
  elapsedMs: number;
  keystrokes: KeystrokeEvent[];
}

function getBaseUrl(): string {
  return useSettingsStore.getState().serverUrl || 'http://localhost:4000';
}

/** Lets the server mark the player's own rows without the token appearing in an address. */
function playerHeader(): Record<string, string> {
  return { 'X-Player-Token': useSettingsStore.getState().playerToken };
}

/** True for a server on the internet, as opposed to one on this computer or the local network. */
export function isHostedServer(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname.includes('.') && /[a-z]$/i.test(hostname);
  } catch {
    return false;
  }
}

const WAKE_DELAYS_MS = [1000, 2000, 3000, 4000, 5000];

/**
 * A free hosted server sleeps when nobody uses it, and the host answers the first requests with a
 * gateway error while it starts. Without CORS headers the browser reports that as a network error.
 */
async function request(url: string, init?: RequestInit): Promise<Response> {
  const delays = isHostedServer(url) ? WAKE_DELAYS_MS : [];
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= delays.length;
    try {
      const res = await fetch(url, init);
      if (last || ![502, 503, 504].includes(res.status)) return res;
    } catch (err) {
      if (last || !navigator.onLine) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
  }
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const res = await request(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  async health(customUrl?: string): Promise<{ ok: boolean; lanIps?: string[]; publicUrl?: string; port?: number; playersOnline?: number }> {
    const base = (customUrl ?? getBaseUrl()).replace(/\/+$/, '');
    const res = await request(`${base}/api/health`);
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    return res.json();
  },

  async registerPlayer(token: string, nickname: string): Promise<{ player: PlayerProfile }> {
    return fetchJson('/api/players/register', {
      method: 'POST',
      body: JSON.stringify({ token, nickname }),
    });
  },

  async submitSoloResult(payload: {
    token: string;
    nickname: string;
    mode: string;
    subMode: string;
    difficulty: string;
    targetText: string;
    typedText: string;
    elapsedMs: number;
    keystrokes: KeystrokeEvent[];
    keyStats: KeyStat[];
  }): Promise<{
    result: TestResultRecord;
    profile: PlayerProfile;
    newlyUnlocked: string[];
  }> {
    return fetchJson('/api/results', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async registerCertificate(run: CertificateRun): Promise<CertificateClaim> {
    return fetchJson('/api/certificates', { method: 'POST', body: JSON.stringify(run) });
  },

  async nameCertificate(code: string, claim: string, name: string): Promise<{ ok: boolean }> {
    return fetchJson(`/api/certificates/${encodeURIComponent(code)}/name`, {
      method: 'POST',
      body: JSON.stringify({ claim, name }),
    });
  },

  async checkCertificate(code: string): Promise<{ certificate: CertificateRecord }> {
    return fetchJson(`/api/certificates/${encodeURIComponent(code)}`);
  },

  async getLeaderboard(params: {
    mode?: string;
    subMode?: string;
    period?: LeaderboardPeriod;
  }): Promise<{ entries: LeaderboardEntry[]; myPlayerId?: string }> {
    const qs = new URLSearchParams();
    if (params.mode) qs.set('mode', params.mode);
    if (params.subMode) qs.set('subMode', params.subMode);
    if (params.period) qs.set('period', params.period);
    return fetchJson(`/api/leaderboard?${qs.toString()}`, { headers: playerHeader() });
  },

  async getDailyChallenge(): Promise<DailyChallengeInfo> {
    return fetchJson('/api/daily', { headers: playerHeader() });
  },

  async getPlayerStats(): Promise<{
    profile: PlayerProfile | null;
    results: TestResultRecord[];
    keyStats: KeyStat[];
  }> {
    return fetchJson('/api/stats', { headers: playerHeader() });
  },
};
