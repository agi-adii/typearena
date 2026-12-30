import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type KeystrokeEvent,
  type TypingMetrics,
  computeMetrics,
  extractKeyStats,
  validateSubmission,
  calculateXpEarned,
  generateCertificateCode,
  generateWeakKeyLesson,
} from '@typearena/shared';
import { TypingArea } from '../components/typing/TypingArea';
import { LiveKeyboard } from '../components/keyboard/LiveKeyboard';
import { ResultsSummary } from '../components/typing/ResultsSummary';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { registerRun } from '../store/useCertificateStore';

export const PracticePage: React.FC = () => {
  const nickname = useSettingsStore((s) => s.nickname);
  const playerToken = useSettingsStore((s) => s.playerToken);
  const keyStatsMap = useLocalHistoryStore((s) => s.keyStatsMap);
  const addResult = useLocalHistoryStore((s) => s.addResult);

  const keyStatsList = useMemo(() => Object.values(keyStatsMap), [keyStatsMap]);

  const [lesson, setLesson] = useState(() => generateWeakKeyLesson(keyStatsList, 35));
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(false);
  const [finished, setFinished] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const keystrokesRef = useRef<KeystrokeEvent[]>([]);
  const startTimeRef = useRef<number | null>(null);
  const doneRef = useRef(false);

  const [finalResult, setFinalResult] = useState<{
    metrics: TypingMetrics;
    xpEarned: number;
    verified: boolean;
    newlyUnlocked: string[];
    certificateCode: string;
  } | null>(null);

  const regenerate = useCallback(() => {
    setLesson(generateWeakKeyLesson(Object.values(useLocalHistoryStore.getState().keyStatsMap), 35));
    setTyped('');
    setActive(false);
    setFinished(false);
    setElapsedMs(0);
    setFinalResult(null);
    keystrokesRef.current = [];
    startTimeRef.current = null;
    doneRef.current = false;
  }, []);

  useEffect(() => {
    if (!active || finished) return;
    const id = window.setInterval(() => {
      if (startTimeRef.current !== null) {
        setElapsedMs(Math.round(performance.now() - startTimeRef.current));
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [active, finished]);

  const completeLesson = (finalTyped: string, finalMs: number) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setActive(false);
    setFinished(true);
    const ks = keystrokesRef.current;
    const metrics = computeMetrics({
      targetText: lesson.text,
      typedText: finalTyped,
      elapsedMs: Math.max(finalMs, 100),
      keystrokes: ks,
    });
    const validation = validateSubmission({
      targetText: lesson.text,
      typedText: finalTyped,
      elapsedMs: Math.max(finalMs, 100),
      keystrokes: ks,
    });
    const keyStats = extractKeyStats(ks);
    const xpEarned = validation.valid
      ? calculateXpEarned({
          wpm: metrics.wpm,
          accuracy: metrics.accuracy,
          correctChars: metrics.correctChars,
        })
      : 0;
    const certCode = generateCertificateCode();
    const { newlyUnlocked } = addResult({
      id: `practice-${Date.now()}`,
      playerId: playerToken,
      nickname: nickname || 'Guest Typist',
      mode: 'practice',
      subMode: lesson.targetKeys.join(''),
      difficulty: 'medium',
      wpm: metrics.wpm,
      rawWpm: metrics.rawWpm,
      accuracy: metrics.accuracy,
      consistency: metrics.consistency,
      correctChars: metrics.correctChars,
      incorrectChars: metrics.incorrectChars,
      durationMs: Math.max(finalMs, 100),
      createdAt: new Date().toISOString(),
      xpEarned,
      verified: validation.valid,
      timeline: metrics.timeline,
      keyStats,
      certificateCode: certCode,
    });
    if (validation.valid) {
      registerRun(certCode, {
        mode: 'practice',
        subMode: lesson.targetKeys.join('') || 'all',
        targetText: lesson.text,
        typedText: finalTyped,
        elapsedMs: Math.max(finalMs, 100),
        keystrokes: ks,
      });
    }
    setFinalResult({
      metrics,
      xpEarned,
      verified: validation.valid,
      newlyUnlocked,
      certificateCode: certCode,
    });
  };

  const weakestKeysSummary = useMemo(() => {
    return [...keyStatsList]
      .filter((k) => /^[a-z]$/.test(k.key) && k.attempts >= 2 && k.errors > 0)
      .sort((a, b) => b.errors / b.attempts - a.errors / a.attempts)
      .slice(0, 6);
  }, [keyStatsList]);

  const liveMetrics = useMemo(() => {
    if (!typed.length) return { wpm: 0, accuracy: 100 };
    const m = computeMetrics({
      targetText: lesson.text,
      typedText: typed,
      // The first letters come too soon after the start to say anything about speed
      elapsedMs: Math.max(elapsedMs, 1000),
      keystrokes: keystrokesRef.current,
    });
    return { wpm: Math.round(m.wpm), accuracy: m.accuracy };
  }, [lesson.text, typed, elapsedMs]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Practice your weak keys</h1>
          <p className="page-sub">Each drill is built from the keys you miss or slow down on most</p>
        </div>
        <button className="btn" onClick={regenerate}>
          New drill
        </button>
      </div>

      <div className="between">
        <div className="row">
          <span className="soft">This drill</span>
          {lesson.targetKeys.map((k) => (
            <kbd key={k} className="lg">
              {k.toUpperCase()}
            </kbd>
          ))}
        </div>
        {weakestKeysSummary.length > 0 && (
          <div className="row soft num">
            Most missed:
            {weakestKeysSummary.map((k) => (
              <span key={k.key} title={`${k.attempts} presses`}>
                {k.key.toUpperCase()} {Math.round((k.errors / k.attempts) * 100)}%
              </span>
            ))}
          </div>
        )}
      </div>

      {!finished ? (
        <div className="stack">
          <div className="hud">
            <span className="hud-main">
              {Math.round((typed.length / Math.max(1, lesson.text.length)) * 100)}%
            </span>
            <span className="hud-item">
              <b>{liveMetrics.wpm}</b> wpm
            </span>
            <span className="hud-item">
              <b>{liveMetrics.accuracy.toFixed(0)}%</b> accuracy
            </span>
            <span className="hud-end">Aim for accuracy first, speed follows</span>
          </div>

          <TypingArea
            text={lesson.text}
            typed={typed}
            active={active}
            disabled={finished}
            elapsedMs={elapsedMs}
            onStart={() => {
              startTimeRef.current = performance.now();
              setActive(true);
            }}
            onTypeChange={(next, ev) => {
              keystrokesRef.current.push(ev);
              setTyped(next);
              const ms =
                startTimeRef.current !== null
                  ? Math.max(1, Math.round(performance.now() - startTimeRef.current))
                  : Math.max(1, ev.t);
              setElapsedMs(ms);
              if (next.length >= lesson.text.length) {
                completeLesson(next, ms);
              }
            }}
          />
          <LiveKeyboard expected={lesson.text[typed.length]} />
        </div>
      ) : (
        finalResult && (
          <ResultsSummary
            metrics={finalResult.metrics}
            nickname={nickname || 'Guest'}
            modeLabel={`Keys ${lesson.targetKeys.map((k) => k.toUpperCase()).join(', ')}`}
            xpEarned={finalResult.xpEarned}
            verified={finalResult.verified}
            newlyUnlocked={finalResult.newlyUnlocked}
            certificateCode={finalResult.certificateCode}
            onRestart={() => {
              setTyped('');
              setActive(false);
              setFinished(false);
              setElapsedMs(0);
              setFinalResult(null);
              keystrokesRef.current = [];
              startTimeRef.current = null;
              doneRef.current = false;
            }}
            onNext={regenerate}
          />
        )
      )}
    </div>
  );
};
