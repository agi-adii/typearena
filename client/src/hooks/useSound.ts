import { useCallback, useRef } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';

export function useSound() {
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const soundVolume = useSettingsStore((s) => s.soundVolume);
  const ctxRef = useRef<AudioContext | null>(null);

  const getContext = () => {
    if (!ctxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        ctxRef.current = new AudioCtx();
      }
    }
    if (ctxRef.current && ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  };

  const playKeypress = useCallback(
    (isError = false) => {
      if (!soundEnabled) return;
      const ctx = getContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (isError) {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.065);
        gain.gain.setValueAtTime(0.08 * soundVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      } else {
        // Crisp tactile mechanical click
        osc.type = 'triangle';
        const baseFreq = 520 + (Math.random() * 80 - 40);
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(180, now + 0.032);
        gain.gain.setValueAtTime(0.09 * soundVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      }

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);
    },
    [soundEnabled, soundVolume],
  );

  const playCountdownTick = useCallback(
    (isGo = false) => {
      if (!soundEnabled) return;
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isGo ? 880 : 520, now);
      gain.gain.setValueAtTime(0.11 * soundVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.22 : 0.11));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    },
    [soundEnabled, soundVolume],
  );

  return { playKeypress, playCountdownTick };
}
