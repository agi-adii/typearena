import { create } from 'zustand';
import { persist } from 'zustand/middleware';

function generateToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getHostedServerUrl(): string | null {
  const url = import.meta.env.VITE_SERVER_URL?.trim().replace(/\/+$/, '');
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * The address set when the site was built, if any. Otherwise, in a browser the server that hosts
 * the site also runs the game; desktop and Vite dev use localhost.
 */
function getDefaultServerUrl(): string {
  const hosted = getHostedServerUrl();
  if (hosted) return hosted;
  const { protocol, origin, port } = window.location;
  const isHostedSite = protocol.startsWith('http') && port !== '5173';
  return isHostedSite ? origin : 'http://localhost:4000';
}

export interface SettingsState {
  playerToken: string;
  nickname: string;
  serverUrl: string;
  soundEnabled: boolean;
  soundVolume: number;
  showGhostCaret: boolean;
  fontSize: number;
  theme: 'dark' | 'light';
  showKeyboard: boolean;
  certificateName: string;
  setNickname: (nickname: string) => void;
  setServerUrl: (url: string) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setSoundVolume: (vol: number) => void;
  setShowGhostCaret: (show: boolean) => void;
  setFontSize: (size: number) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  setShowKeyboard: (show: boolean) => void;
  setCertificateName: (name: string) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      playerToken: generateToken(),
      nickname: '',
      serverUrl: getDefaultServerUrl(),
      soundEnabled: true,
      soundVolume: 0.7,
      showGhostCaret: true,
      fontSize: 28,
      theme: 'dark',
      showKeyboard: true,
      certificateName: '',
      setNickname: (nickname) => set({ nickname: nickname.trim() }),
      setServerUrl: (serverUrl) => set({ serverUrl: serverUrl.trim().replace(/\/+$/, '') }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      setSoundVolume: (soundVolume) => set({ soundVolume }),
      setShowGhostCaret: (showGhostCaret) => set({ showGhostCaret }),
      setFontSize: (fontSize) => set({ fontSize }),
      setTheme: (theme) => set({ theme }),
      setShowKeyboard: (showKeyboard) => set({ showKeyboard }),
      setCertificateName: (certificateName) => set({ certificateName }),
    }),
    {
      name: 'typearena-settings-v1',
      merge: (saved, current) => {
        const merged = { ...current, ...(saved as Partial<SettingsState>) };
        // Saved before the site had its own race server: the website itself cannot run races
        if (getHostedServerUrl() && merged.serverUrl === window.location.origin) {
          merged.serverUrl = current.serverUrl;
        }
        return merged;
      },
    },
  ),
);
