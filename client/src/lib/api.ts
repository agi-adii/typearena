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

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const res = await fetch(url, {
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
    const res = await fetch(`${base}/api/health`);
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
  }): Promise<{ entries: LeaderboardEntry[] }> {
    const qs = new URLSearchParams();
    if (params.mode) qs.set('mode', params.mode);
    if (params.subMode) qs.set('subMode', params.subMode);
    if (params.period) qs.set('period', params.period);
    return fetchJson(`/api/leaderboard?${qs.toString()}`);
  },

  async getDailyChallenge(token?: string): Promise<DailyChallengeInfo> {
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    return fetchJson(`/api/daily${qs}`);
  },

  async getPlayerStats(token: string): Promise<{
    profile: PlayerProfile | null;
    results: TestResultRecord[];
    keyStats: KeyStat[];
  }> {
    return fetchJson(`/api/stats/${encodeURIComponent(token)}`);
  },
};
