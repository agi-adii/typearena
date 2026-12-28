import React, { useMemo } from 'react';
import type { KeyStat } from '@typearena/shared';
import { KEY_ROWS, keyWidth } from '../keyboard/layout';

interface KeyboardHeatmapProps {
  keyStats: KeyStat[];
}

const tint = (pct: number) => `color-mix(in srgb, var(--negative) ${pct}%, var(--surface))`;

const LEVELS = [
  { min: 15, bg: tint(60), label: '15% errors or more' },
  { min: 7, bg: tint(35), label: '7 to 14%' },
  { min: 2, bg: tint(15), label: '2 to 6%' },
  { min: 0, bg: 'var(--raised)', label: 'Under 2%' },
];

export const KeyboardHeatmap: React.FC<KeyboardHeatmapProps> = ({ keyStats }) => {
  const byKey = useMemo(
    () => new Map(keyStats.map((k) => [k.key.toLowerCase(), k])),
    [keyStats],
  );

  return (
    <div className="section">
      <div className="scroll-x">
        <div className="keyboard heat">
          {KEY_ROWS.map((row, i) => (
            <div key={i} className="keyboard-row">
              {row.map((k) => {
                const typable = Boolean(k.label) || k.id === ' ';
                const name = k.id === ' ' ? 'Space' : k.label.toUpperCase();
                const stat = byKey.get(k.id);
                const rate = stat?.attempts ? (stat.errors / stat.attempts) * 100 : null;
                const level = rate === null ? null : LEVELS.find((l) => rate >= l.min);
                return (
                  <div
                    key={k.id}
                    className={`key ${level ? '' : 'blank'}`}
                    style={{
                      width: keyWidth(k.units),
                      background: level?.bg,
                      color: level ? 'var(--text)' : undefined,
                    }}
                    title={
                      !typable
                        ? undefined
                        : stat && rate !== null
                          ? `${name}: ${stat.attempts} presses, ${stat.errors} errors (${Math.round(rate)}%), ${Math.round(stat.totalTimeMs / stat.attempts)} ms average`
                          : `${name}: no data yet`
                    }
                  >
                    {k.label}
                    {rate !== null && <small className="num">{Math.round(rate)}%</small>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="legend">
        {[...LEVELS].reverse().map((l) => (
          <span key={l.label}>
            <i style={{ background: l.bg }} />
            {l.label}
          </span>
        ))}
        <span>
          <i />
          Not typed yet
        </span>
      </div>
    </div>
  );
};
