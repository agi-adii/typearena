import React, { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Award, Check, Lock } from 'lucide-react';
import { ACHIEVEMENTS, getLevelFromXp, type TestResultRecord } from '@typearena/shared';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { AXIS_TICK, TOOLTIP_STYLE } from '../components/stats/chartStyle';
import { testName } from '../lib/testName';
import { KeyboardHeatmap } from '../components/stats/KeyboardHeatmap';
import { ResultCertificateModal } from '../components/typing/ResultCertificateModal';

export const StatsPage: React.FC = () => {
  const results = useLocalHistoryStore((s) => s.results);
  const keyStatsMap = useLocalHistoryStore((s) => s.keyStatsMap);
  const xp = useLocalHistoryStore((s) => s.xp);
  const streakDays = useLocalHistoryStore((s) => s.streakDays);
  const achievements = useLocalHistoryStore((s) => s.achievements);
  const nickname = useSettingsStore((s) => s.nickname);

  const [selectedCert, setSelectedCert] = useState<TestResultRecord | null>(null);

  const keyStatsList = useMemo(() => Object.values(keyStatsMap), [keyStatsMap]);
  const levelInfo = getLevelFromXp(xp);

  const summary = useMemo(() => {
    const valid = results.filter((r) => r.verified);
    if (valid.length === 0) {
      return { bestWpm: 0, avgWpm: 0, avgAcc: 100, totalTests: results.length };
    }
    const bestWpm = Math.max(...valid.map((r) => r.wpm));
    const avgWpm = valid.reduce((s, r) => s + r.wpm, 0) / valid.length;
    const avgAcc = valid.reduce((s, r) => s + r.accuracy, 0) / valid.length;
    return {
      bestWpm: Math.round(bestWpm),
      avgWpm: Math.round(avgWpm),
      avgAcc: Math.round(avgAcc * 10) / 10,
      totalTests: results.length,
    };
  }, [results]);

  const progressChartData = useMemo(() => {
    return [...results]
      .filter((r) => r.verified)
      .slice(0, 30)
      .reverse()
      .map((r, idx) => ({
        run: idx + 1,
        wpm: Math.round(r.wpm),
        accuracy: Math.round(r.accuracy),
        mode: `${r.mode} (${r.subMode})`,
      }));
  }, [results]);

  const unlockedSet = useMemo(() => new Set(achievements), [achievements]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{nickname ? `${nickname}'s stats` : 'Your stats'}</h1>
          <p className="page-sub num">
            Level {levelInfo.level}, {levelInfo.currentLevelXp} of {levelInfo.nextLevelXp} XP to the
            next. {streakDays}-day streak.
          </p>
        </div>
      </div>

      <div className="figures lg">
        <div className="figure">
          <span>Best speed, wpm</span>
          <b className="accent">{summary.bestWpm}</b>
        </div>
        <div className="figure">
          <span>Average speed, wpm</span>
          <b>{summary.avgWpm}</b>
        </div>
        <div className="figure">
          <span>Average accuracy</span>
          <b>{results.length ? `${summary.avgAcc}%` : '0%'}</b>
        </div>
        <div className="figure">
          <span>Tests finished</span>
          <b>{summary.totalTests}</b>
        </div>
      </div>

      <section className="section">
        <div className="between">
          <h2 className="section-title">Last 30 tests</h2>
          <div className="legend">
            <span>
              <i style={{ background: 'var(--accent)' }} /> Speed, wpm
            </span>
            <span>
              <i style={{ background: 'var(--text-3)' }} /> Accuracy, %
            </span>
          </div>
        </div>
        {progressChartData.length === 0 ? (
          <p className="empty">Finish a test and your speed will be plotted here</p>
        ) : (
          <div className="chart">
            <ResponsiveContainer>
              <LineChart data={progressChartData} margin={{ top: 8, right: -16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="run" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis yAxisId="left" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[50, 100]}
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip {...TOOLTIP_STYLE} />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="accuracy"
                  name="Accuracy (%)"
                  stroke="var(--text-3)"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="wpm"
                  name="Speed (wpm)"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: 'var(--accent)', strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="section">
        <div>
          <h2 className="section-title">Errors by key</h2>
          <p className="soft">Redder keys are the ones you miss most. Hover a key for details.</p>
        </div>
        <KeyboardHeatmap keyStats={keyStatsList} />
      </section>

      <section className="section">
        <h2 className="section-title">Recent tests</h2>
        {results.length === 0 ? (
          <p className="soft">No tests yet</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Test</th>
                  <th className="right">WPM</th>
                  <th className="right wide">Raw</th>
                  <th className="right">Accuracy</th>
                  <th className="right wide">Consistency</th>
                  <th className="right wide">XP</th>
                  <th className="right">
                    <span className="sr-only">Certificate</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="wide">
                        {new Date(r.createdAt).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                      <span className="phone-only">
                        {new Date(r.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </td>
                    <td>{testName(r.mode, r.subMode)}</td>
                    <td className="right speed">{Math.round(r.wpm)}</td>
                    <td className="right wide">{Math.round(r.rawWpm)}</td>
                    <td className="right">{r.accuracy.toFixed(1)}%</td>
                    <td className="right wide">{Math.round(r.consistency)}%</td>
                    <td className="right wide">+{r.xpEarned}</td>
                    <td className="right">
                      {!r.verified ? (
                        <span className="negative">Not counted</span>
                      ) : (
                        r.wpm > 0 && (
                          <button className="btn btn-quiet btn-sm" aria-label="Certificate" onClick={() => setSelectedCert(r)}>
                            <Award className="phone-only" aria-hidden />
                            <span className="wide">Certificate</span>
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section">
        <h2 className="section-title">
          Achievements{' '}
          <span className="muted num">
            {achievements.length} of {ACHIEVEMENTS.length}
          </span>
        </h2>
        <div className="achievements">
          {ACHIEVEMENTS.map((a) => {
            const done = unlockedSet.has(a.id);
            return (
              <div key={a.id} className={`achievement ${done ? 'done' : ''}`}>
                {done ? <Check aria-label="Earned" /> : <Lock aria-label="Not earned yet" />}
                <div>
                  <b>{a.name}</b>
                  {a.description.replace(/\.$/, '')}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {selectedCert && (
        <ResultCertificateModal
          open={Boolean(selectedCert)}
          onClose={() => setSelectedCert(null)}
          nickname={selectedCert.nickname || nickname || 'Guest'}
          wpm={selectedCert.wpm}
          accuracy={selectedCert.accuracy}
          testedAt={selectedCert.createdAt}
          certificateCode={selectedCert.certificateCode || 'TA-VERIFIED'}
        />
      )}
    </div>
  );
};
