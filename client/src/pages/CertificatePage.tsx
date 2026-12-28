import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CertificateSheet } from '../components/typing/CertificateSheet';
import { testName } from '../lib/testName';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { useSettingsStore } from '../store/useSettingsStore';

export const CertificatePage: React.FC = () => {
  const navigate = useNavigate();
  const nickname = useSettingsStore((s) => s.nickname);
  const results = useLocalHistoryStore((s) => s.results);

  const eligible = useMemo(
    () =>
      results
        .filter((r) => r.verified && r.wpm > 0)
        .sort((a, b) => b.wpm - a.wpm || b.accuracy - a.accuracy),
    [results],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const result = eligible.find((r) => r.id === selectedId) ?? eligible[0];

  const startTest = () => navigate('/?time=60');

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Get your typing certificate</h1>
          <p className="page-sub">Shows your name, speed and accuracy. Free, no account needed.</p>
        </div>
        <div className="row">
          <button className="btn btn-quiet" onClick={() => navigate('/check')}>
            Check a certificate
          </button>
          {result && (
            <button className="btn" onClick={startTest}>
              Take a new test
            </button>
          )}
        </div>
      </div>

      {result ? (
        <div className="stack certificate">
          <label className="field">
            Test to certify, fastest first
            <select
              className="select"
              value={result.id}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {eligible.map((r) => (
                <option key={r.id} value={r.id}>
                  {Math.round(r.wpm)} wpm, {r.accuracy.toFixed(1)}% accuracy ({testName(r.mode, r.subMode)},{' '}
                  {new Date(r.createdAt).toLocaleDateString()})
                </option>
              ))}
            </select>
          </label>
          <CertificateSheet
            nickname={result.nickname || nickname}
            wpm={result.wpm}
            rawWpm={result.rawWpm}
            accuracy={result.accuracy}
            durationMs={result.durationMs}
            testedAt={result.createdAt}
            certificateCode={result.certificateCode || ''}
          />
        </div>
      ) : (
        <div className="panel stack certificate">
          <h2 className="section-title">Start with a one-minute test</h2>
          <p className="soft">
            Type the text you are shown for 60 seconds. Your certificate is ready as soon as you finish,
            and you can repeat the test as often as you like.
          </p>
          <div>
            <button className="btn btn-primary" onClick={startTest}>
              Start the test
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
