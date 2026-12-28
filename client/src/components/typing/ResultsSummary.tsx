import React, { useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Award } from 'lucide-react';
import { ACHIEVEMENTS, type TypingMetrics } from '@typearena/shared';
import { ResultCertificateModal } from './ResultCertificateModal';
import { AXIS_TICK, TOOLTIP_STYLE } from '../stats/chartStyle';

interface ResultsSummaryProps {
  metrics: TypingMetrics;
  nickname: string;
  modeLabel: string;
  xpEarned: number;
  verified: boolean;
  flagReason?: string;
  newlyUnlocked?: string[];
  certificateCode: string;
  onRestart: () => void;
  onNext?: () => void;
}

export const ResultsSummary: React.FC<ResultsSummaryProps> = ({
  metrics,
  nickname,
  modeLabel,
  xpEarned,
  verified,
  flagReason,
  newlyUnlocked = [],
  certificateCode,
  onRestart,
  onNext,
}) => {
  const [certOpen, setCertOpen] = useState(false);
  const [testedAt] = useState(() => new Date().toISOString());

  // The server does not register runs without a speed, so their certificates could not be checked
  const canCertify = verified && metrics.wpm > 0;

  const figures = [
    { label: 'Test', value: modeLabel },
    { label: 'Raw speed', value: `${Math.round(metrics.rawWpm)} wpm` },
    { label: 'Consistency', value: `${metrics.consistency.toFixed(0)}%` },
    { label: 'Characters', value: `${metrics.correctChars} right, ${metrics.incorrectChars} wrong` },
    { label: 'Time', value: `${(metrics.elapsedMs / 1000).toFixed(1)}s` },
    { label: 'XP', value: `+${xpEarned}` },
  ];

  return (
    <section className="result" aria-label="Test result">
      {!verified && (
        <div className="notice bad" role="alert">
          This result does not count: {flagReason || 'the typing pattern looked automated'}
        </div>
      )}

      <div className="result-main">
        <div>
          <div className="result-big">
            <span>Words per minute</span>
            <b>{Math.round(metrics.wpm)}</b>
          </div>
          <div className="result-big">
            <span>Accuracy</span>
            <b>{metrics.accuracy.toFixed(0)}%</b>
          </div>
        </div>

        {metrics.timeline.length > 0 && (
          <div className="chart">
            <ResponsiveContainer>
              <AreaChart data={metrics.timeline} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="second"
                  tick={AXIS_TICK}
                  tickFormatter={(v) => `${v}s`}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <Tooltip {...TOOLTIP_STYLE} labelFormatter={(v) => `${v}s`} />
                <Area
                  type="monotone"
                  dataKey="rawWpm"
                  name="Raw"
                  stroke="var(--text-3)"
                  fill="none"
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="wpm"
                  name="Net"
                  stroke="var(--accent)"
                  fill="var(--accent)"
                  fillOpacity={0.08}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="figures">
        {figures.map((f) => (
          <div key={f.label} className="figure">
            <span>{f.label}</span>
            <b>{f.value}</b>
          </div>
        ))}
      </div>

      {newlyUnlocked.length > 0 && (
        <p className="soft">
          New achievements:{' '}
          <span className="accent">
            {newlyUnlocked
              .map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.name ?? id)
              .join(', ')}
          </span>
        </p>
      )}

      {verified && !canCertify && (
        <p className="soft">
          There is no certificate for a result of 0 words per minute. Type the words shown to earn one
        </p>
      )}

      <div className="row">
        {canCertify && (
          <button className="btn btn-primary" onClick={() => setCertOpen(true)}>
            <Award /> Get certificate
          </button>
        )}
        {onNext && (
          <button className="btn" onClick={onNext}>
            Next test
          </button>
        )}
        <button className="btn btn-quiet" onClick={onRestart}>
          Repeat this text
        </button>
      </div>

      <ResultCertificateModal
        open={certOpen}
        onClose={() => setCertOpen(false)}
        nickname={nickname}
        wpm={metrics.wpm}
        accuracy={metrics.accuracy}
        testedAt={testedAt}
        certificateCode={certificateCode}
      />
    </section>
  );
};
