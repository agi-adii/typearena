import React, { useEffect, useRef, useState } from 'react';
import type {
  DailyChallengeInfo,
  LeaderboardEntry,
  LeaderboardPeriod,
} from '@typearena/shared';
import { api } from '../lib/api';
import { useNavigate } from 'react-router-dom';
import { testName } from '../lib/testName';

const MODE_FILTERS = [
  { id: 'all', label: 'Every type' },
  { id: 'time', label: 'Time' },
  { id: 'words', label: 'Words' },
  { id: 'code', label: 'Code' },
  { id: 'multiplayer', label: 'Races' },
];
const PERIODS: { id: LeaderboardPeriod; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'all', label: 'All time' },
];

export const LeaderboardPage: React.FC = () => {
  const navigate = useNavigate();

  const [tab, setTab] = useState<'global' | 'daily'>('global');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [myPlayerId, setMyPlayerId] = useState<string>();
  const [daily, setDaily] = useState<DailyChallengeInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only the newest request may fill the page: an older one can answer later, for another filter
  const requestRef = useRef(0);

  const loadData = async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      if (tab === 'global') {
        const res = await api.getLeaderboard({
          mode: modeFilter === 'all' ? undefined : modeFilter,
          period,
        });
        if (request !== requestRef.current) return;
        setEntries(res.entries);
        setMyPlayerId(res.myPlayerId);
      } else {
        const info = await api.getDailyChallenge();
        if (request !== requestRef.current) return;
        setDaily(info);
        setMyPlayerId(info.myPlayerId);
      }
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(
        `The leaderboard could not be loaded. Check the race server in Settings. (${(err as Error).message})`,
      );
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tab, period, modeFilter]);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Leaderboard</h1>
        <button className="btn btn-sm" onClick={loadData} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="section">
        <div className="options">
          <button
            className={`option ${tab === 'global' ? 'active' : ''}`}
            aria-pressed={tab === 'global'}
            onClick={() => setTab('global')}
          >
            All tests
          </button>
          <button
            className={`option ${tab === 'daily' ? 'active' : ''}`}
            aria-pressed={tab === 'daily'}
            onClick={() => setTab('daily')}
          >
            Daily passage
          </button>
          {tab === 'global' && (
            <>
              <span className="option-divider" />
              {MODE_FILTERS.map((m) => (
                <button
                  key={m.id}
                  className={`option ${modeFilter === m.id ? 'active' : ''}`}
                  aria-pressed={modeFilter === m.id}
                  onClick={() => setModeFilter(m.id)}
                >
                  {m.label}
                </button>
              ))}
              <span className="option-divider" />
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  className={`option ${period === p.id ? 'active' : ''}`}
                  aria-pressed={period === p.id}
                  onClick={() => setPeriod(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </>
          )}
        </div>

        {error && (
          <div className="notice bad" role="alert">
            {error}
          </div>
        )}

        {tab === 'global' &&
          !error &&
          (entries.length === 0 ? (
            <p className="empty">
              {loading
                ? 'Loading scores'
                : 'No scores here yet. Set a nickname in Settings, finish a test and yours will be the first.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Player</th>
                    <th className="right">WPM</th>
                    <th className="right wide">Raw</th>
                    <th className="right">Accuracy</th>
                    <th>Test</th>
                    <th className="right wide">Level</th>
                    <th className="right wide">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr
                      key={`${e.playerId}-${e.rank}`}
                      className={e.playerId === myPlayerId ? 'me' : ''}
                    >
                      <td>{e.rank}</td>
                      <td className="strong">{e.nickname}</td>
                      <td className="right speed">{Math.round(e.wpm)}</td>
                      <td className="right wide">{Math.round(e.rawWpm)}</td>
                      <td className="right">{e.accuracy.toFixed(1)}%</td>
                      <td>{testName(e.mode, e.subMode)}</td>
                      <td className="right wide">{e.level}</td>
                      <td className="right wide">{new Date(e.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {tab === 'daily' && daily && !error && (
          <div className="stack">
            <div className="panel between">
              <div>
                <h2 className="section-title">{daily.title}</h2>
                <p className="soft">
                  Everyone types the same passage on {daily.date}. Difficulty: {daily.difficulty}.
                </p>
              </div>
              <button className="btn btn-primary" onClick={() => navigate('/?mode=daily')}>
                Type today&apos;s passage
              </button>
            </div>

            {daily.leaderboard.length === 0 ? (
              <p className="empty">Nobody has finished today&apos;s passage yet</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Player</th>
                      <th className="right">WPM</th>
                      <th className="right">Accuracy</th>
                      <th className="right">Finished</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.leaderboard.map((e) => (
                      <tr key={e.playerId} className={e.playerId === myPlayerId ? 'me' : ''}>
                        <td>{e.rank}</td>
                        <td className="strong">{e.nickname}</td>
                        <td className="right speed">{Math.round(e.wpm)}</td>
                        <td className="right">{e.accuracy.toFixed(1)}%</td>
                        <td className="right">{new Date(e.createdAt).toLocaleTimeString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
