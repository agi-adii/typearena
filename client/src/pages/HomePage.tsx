import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RotateCcw, Volume2, VolumeX } from 'lucide-react';
import {
  type SoloMode,
  type Difficulty,
  type CodeLanguage,
  type TimeDuration,
  type WordCount,
  type KeystrokeEvent,
  type GhostPoint,
  type TypingMetrics,
  computeMetrics,
  extractKeyStats,
  validateSubmission,
  calculateXpEarned,
  generateCertificateCode,
  generateWordText,
  pickQuote,
  pickCodeSnippet,
  generateDailyChallengeText,
} from '@typearena/shared';
import { TypingArea } from '../components/typing/TypingArea';
import { LiveKeyboard } from '../components/keyboard/LiveKeyboard';
import { ResultsSummary } from '../components/typing/ResultsSummary';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { registerRun } from '../store/useCertificateStore';
import { api } from '../lib/api';

const MODES: { id: SoloMode; label: string }[] = [
  { id: 'time', label: 'Time' },
  { id: 'words', label: 'Words' },
  { id: 'quotes', label: 'Quote' },
  { id: 'code', label: 'Code' },
  { id: 'custom', label: 'Your text' },
  { id: 'daily', label: 'Daily passage' },
];
const TIME_OPTIONS: TimeDuration[] = [15, 30, 60, 120];
const WORD_OPTIONS: WordCount[] = [10, 25, 50, 100];
const CODE_LANGUAGES: { id: CodeLanguage; label: string }[] = [
  { id: 'python', label: 'Python' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' },
  { id: 'javascript', label: 'JavaScript' },
];
const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

/** Swaps characters that pasted text often has but a keyboard cannot type. */
function toTypeable(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0\u202f]/g, ' ')
    .replace(/[\u200b\u00ad\ufeff]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/ +$/gm, '')
    .trim();
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const HomePage: React.FC = () => {
  const nickname = useSettingsStore((s) => s.nickname);
  const playerToken = useSettingsStore((s) => s.playerToken);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const setSoundEnabled = useSettingsStore((s) => s.setSoundEnabled);
  const showGhostCaret = useSettingsStore((s) => s.showGhostCaret);
  const setShowGhostCaret = useSettingsStore((s) => s.setShowGhostCaret);

  const addResult = useLocalHistoryStore((s) => s.addResult);
  const getGhostBest = useLocalHistoryStore((s) => s.getGhostBest);

  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<SoloMode>(
    searchParams.get('mode') === 'daily' ? 'daily' : 'time',
  );
  const [duration, setDuration] = useState<TimeDuration>(
    searchParams.get('time') === '60' ? 60 : 30,
  );
  const [wordCount, setWordCount] = useState<WordCount>(25);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [codeLang, setCodeLang] = useState<CodeLanguage>('javascript');
  const [customDraft, setCustomDraft] = useState(
    'Paste anything you want to practise here: study notes, an email you send often, or a page of documentation.',
  );

  const [text, setText] = useState('');
  const [textMeta, setTextMeta] = useState<string>('');
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(false);
  const [finished, setFinished] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const keystrokesRef = useRef<KeystrokeEvent[]>([]);
  const ghostPointsRef = useRef<GhostPoint[]>([]);
  const startTimeRef = useRef<number | null>(null);
  const finishTriggeredRef = useRef(false);

  const [finalResult, setFinalResult] = useState<{
    metrics: TypingMetrics;
    xpEarned: number;
    verified: boolean;
    flagReason?: string;
    newlyUnlocked: string[];
    certificateCode: string;
  } | null>(null);

  const subMode = useMemo(() => {
    if (mode === 'time') return `${duration}s`;
    if (mode === 'words') return `${wordCount}w`;
    if (mode === 'code') return codeLang;
    if (mode === 'daily') return getTodayDateString();
    if (mode === 'quotes') return difficulty;
    return 'custom';
  }, [mode, duration, wordCount, codeLang, difficulty]);

  const modeLabel = useMemo(() => {
    if (mode === 'time') return `${duration} seconds, ${difficulty}`;
    if (mode === 'words') return `${wordCount} words, ${difficulty}`;
    if (mode === 'quotes') return `Quote, ${difficulty}`;
    if (mode === 'code') return `Code, ${CODE_LANGUAGES.find((l) => l.id === codeLang)?.label}`;
    if (mode === 'daily') return `Daily passage, ${getTodayDateString()}`;
    return 'Your text';
  }, [mode, duration, wordCount, difficulty, codeLang]);

  const ghostBest = getGhostBest(`${mode}:${subMode}`);

  const buildNewText = useCallback(
    (
      nextMode = mode,
      nextDur = duration,
      nextWords = wordCount,
      nextDiff = difficulty,
      nextLang = codeLang,
      nextCustom = customDraft,
    ) => {
      setTyped('');
      setActive(false);
      setFinished(false);
      setElapsedMs(0);
      setFinalResult(null);
      keystrokesRef.current = [];
      ghostPointsRef.current = [];
      startTimeRef.current = null;
      finishTriggeredRef.current = false;

      if (nextMode === 'time') {
        // Generate generous word buffer so fast typists don't run out
        const count = nextDur >= 60 ? 220 : 120;
        setText(generateWordText(count, nextDiff));
        setTextMeta('');
      } else if (nextMode === 'words') {
        setText(generateWordText(nextWords, nextDiff));
        setTextMeta('');
      } else if (nextMode === 'quotes') {
        const q = pickQuote(nextDiff);
        setText(q.text);
        setTextMeta(q.author);
      } else if (nextMode === 'code') {
        const snippet = pickCodeSnippet(nextLang, nextDiff);
        setText(snippet.text);
        setTextMeta(snippet.title);
      } else if (nextMode === 'daily') {
        const daily = generateDailyChallengeText(getTodayDateString());
        setText(daily.text);
        setTextMeta(daily.title);
      } else {
        const clean = toTypeable(nextCustom);
        setText(clean.length > 0 ? clean : 'Write or paste some text above to begin.');
        setTextMeta('');
      }
    },
    [mode, duration, wordCount, difficulty, codeLang, customDraft],
  );

  // Initialize text when mode/options change
  useEffect(() => {
    buildNewText();
  }, [mode, duration, wordCount, difficulty, codeLang]);

  const finalizeTest = useCallback(
    (finalTyped: string, finalElapsedMs: number) => {
      if (finishTriggeredRef.current) return;
      finishTriggeredRef.current = true;
      setActive(false);
      setFinished(true);

      const ks = keystrokesRef.current;
      const metrics = computeMetrics({
        targetText: text,
        typedText: finalTyped,
        elapsedMs: Math.max(finalElapsedMs, 100),
        keystrokes: ks,
      });
      const validation = validateSubmission({
        targetText: text,
        typedText: finalTyped,
        elapsedMs: Math.max(finalElapsedMs, 100),
        keystrokes: ks,
      });
      const keyStats = extractKeyStats(ks);
      const xpEarned = validation.valid
        ? calculateXpEarned({
            wpm: metrics.wpm,
            accuracy: metrics.accuracy,
            correctChars: metrics.correctChars,
            isDaily: mode === 'daily',
          })
        : 0;
      const certCode = generateCertificateCode();

      const record = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playerId: playerToken,
        nickname: nickname || 'Guest Typist',
        mode,
        subMode,
        difficulty,
        wpm: metrics.wpm,
        rawWpm: metrics.rawWpm,
        accuracy: metrics.accuracy,
        consistency: metrics.consistency,
        correctChars: metrics.correctChars,
        incorrectChars: metrics.incorrectChars,
        durationMs: Math.max(finalElapsedMs, 100),
        createdAt: new Date().toISOString(),
        xpEarned,
        verified: validation.valid,
        flagReason: validation.reason,
        timeline: metrics.timeline,
        ghostData: ghostPointsRef.current,
        keyStats,
        certificateCode: certCode,
      };

      const { newlyUnlocked } = addResult(record);
      if (validation.valid) {
        registerRun(certCode, {
          mode,
          subMode,
          targetText: text,
          typedText: finalTyped,
          elapsedMs: Math.max(finalElapsedMs, 100),
          keystrokes: ks,
        });
      }
      setFinalResult({
        metrics,
        xpEarned,
        verified: validation.valid,
        flagReason: validation.reason,
        newlyUnlocked,
        certificateCode: certCode,
      });

      // Best-effort sync to server when nickname is set & server is reachable
      if (nickname.trim().length >= 2) {
        api
          .submitSoloResult({
            token: playerToken,
            nickname,
            mode,
            subMode,
            difficulty,
            targetText: text,
            typedText: finalTyped,
            elapsedMs: Math.max(finalElapsedMs, 100),
            keystrokes: ks,
            keyStats,
          })
          .catch(() => {
            // Offline solo works seamlessly without server
          });
      }
    },
    [text, mode, subMode, difficulty, playerToken, nickname, addResult],
  );

  const typedRef = useRef(typed);
  typedRef.current = typed;

  // Live timer loop. Reads what was typed from a ref: restarting the timer at every key would stop
  // it from ticking while someone types fast, and the test would run too long.
  useEffect(() => {
    if (!active || finished) return;
    const id = window.setInterval(() => {
      if (startTimeRef.current === null) return;
      const nowElapsed = Math.round(performance.now() - startTimeRef.current);
      setElapsedMs(nowElapsed);

      if (mode === 'time' && nowElapsed >= duration * 1000) {
        finalizeTest(typedRef.current, duration * 1000);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [active, finished, mode, duration, finalizeTest]);

  // Quick restart shortcut (Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (active || finished)) {
        e.preventDefault();
        buildNewText();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, finished, buildNewText]);

  const handleTypeChange = (nextTyped: string, ev: KeystrokeEvent) => {
    if (finished) return;
    const currentElapsed =
      startTimeRef.current !== null
        ? Math.max(1, Math.round(performance.now() - startTimeRef.current))
        : Math.max(1, ev.t);

    // Time was already up when this key was pressed
    if (mode === 'time' && currentElapsed >= duration * 1000) {
      finalizeTest(typedRef.current, duration * 1000);
      return;
    }

    keystrokesRef.current.push(ev);
    setTyped(nextTyped);
    setElapsedMs(currentElapsed);

    // Record ghost point every ~250ms or every 4 chars
    const lastGhost = ghostPointsRef.current[ghostPointsRef.current.length - 1];
    if (!lastGhost || currentElapsed - lastGhost.t >= 250) {
      const quickMetrics = computeMetrics({
        targetText: text,
        typedText: nextTyped,
        elapsedMs: currentElapsed,
        keystrokes: keystrokesRef.current,
      });
      ghostPointsRef.current.push({
        t: currentElapsed,
        index: nextTyped.length,
        wpm: quickMetrics.wpm,
      });
    }

    // Complete immediately when reaching the end of text
    if (nextTyped.length >= text.length) {
      finalizeTest(nextTyped, currentElapsed);
    }
  };

  const liveMetrics = useMemo(() => {
    if (typed.length === 0) {
      return { wpm: 0, accuracy: 100 };
    }
    const m = computeMetrics({
      targetText: text,
      typedText: typed,
      // The first letters come too soon after the start to say anything about speed
      elapsedMs: Math.max(elapsedMs, 1000),
      keystrokes: keystrokesRef.current,
    });
    return { wpm: Math.round(m.wpm), accuracy: m.accuracy };
  }, [text, typed, elapsedMs]);

  const remainingSeconds =
    mode === 'time' ? Math.max(0, Math.ceil((duration * 1000 - elapsedMs) / 1000)) : null;

  const progressPct =
    text.length > 0 ? Math.min(100, Math.round((typed.length / text.length) * 100)) : 0;

  const chooseMode = (next: SoloMode) => setMode(next);

  return (
    <div className="test">
      <h1 className="sr-only">Typing test</h1>

      <div className={`test-options ${active ? 'dim' : ''}`}>
        <div className="glass-keys" aria-hidden>
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="glass">
          <div className="options" role="group" aria-label="Test type">
            {MODES.map(({ id, label }) => (
              <button
                key={id}
                className={`option ${mode === id ? 'active' : ''}`}
                aria-pressed={mode === id}
                onClick={() => chooseMode(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {mode !== 'custom' && mode !== 'daily' && (
            <div className="options" role="group" aria-label="Test options">
              {mode === 'time' &&
                TIME_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    className={`option ${duration === sec ? 'active' : ''}`}
                    aria-pressed={duration === sec}
                    onClick={() => setDuration(sec)}
                  >
                    {sec}s
                  </button>
                ))}
              {mode === 'words' &&
                WORD_OPTIONS.map((cnt) => (
                  <button
                    key={cnt}
                    className={`option ${wordCount === cnt ? 'active' : ''}`}
                    aria-pressed={wordCount === cnt}
                    onClick={() => setWordCount(cnt)}
                  >
                    {cnt}
                    <span className="wide"> words</span>
                  </button>
                ))}
              {mode === 'code' &&
                CODE_LANGUAGES.map((lang) => (
                  <button
                    key={lang.id}
                    className={`option ${codeLang === lang.id ? 'active' : ''}`}
                    aria-pressed={codeLang === lang.id}
                    onClick={() => setCodeLang(lang.id)}
                  >
                    {lang.label}
                  </button>
                ))}
              {mode !== 'quotes' && (
                <span className={`option-divider ${mode === 'code' ? 'break' : ''}`} />
              )}
              {DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  className={`option ${difficulty === d ? 'active' : ''}`}
                  aria-pressed={difficulty === d}
                  onClick={() => setDifficulty(d)}
                >
                  {d[0].toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="test-body">
        {mode === 'custom' && !active && !finished && (
          <div className="stack tight">
            <label htmlFor="custom-text" className="soft">
              Your text
            </label>
            <textarea
              id="custom-text"
              className="textarea"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
            />
            <div>
              <button
                className="btn btn-sm"
                onClick={() =>
                  buildNewText('custom', duration, wordCount, difficulty, codeLang, customDraft)
                }
              >
                Use this text
              </button>
            </div>
          </div>
        )}

        {!finished && (
          <>
            <div className="hud">
              <span className="hud-main">
                {mode === 'time'
                  ? remainingSeconds
                  : mode === 'words'
                    ? `${typed.length ? typed.split(' ').length - 1 : 0}/${wordCount}`
                    : `${progressPct}%`}
              </span>
              <span className="hud-item">
                <b>{liveMetrics.wpm}</b> wpm
              </span>
              <span className="hud-item">
                <b>{liveMetrics.accuracy.toFixed(0)}%</b> accuracy
              </span>
              <span className="hud-end">
                {textMeta}
                {ghostBest && (
                  <button
                    className={`option ${showGhostCaret ? 'active' : ''}`}
                    aria-pressed={showGhostCaret}
                    onClick={() => setShowGhostCaret(!showGhostCaret)}
                    title="Show a grey caret moving at your best speed for this test"
                  >
                    Race your best, {Math.round(ghostBest.wpm)} wpm
                  </button>
                )}
                <button
                  className="icon-btn"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  aria-label={soundEnabled ? 'Mute key sounds' : 'Turn on key sounds'}
                  title={soundEnabled ? 'Mute key sounds' : 'Turn on key sounds'}
                >
                  {soundEnabled ? <Volume2 /> : <VolumeX />}
                </button>
                <button
                  className="icon-btn"
                  onClick={() => buildNewText()}
                  aria-label="New text"
                  title="New text"
                >
                  <RotateCcw />
                </button>
              </span>
            </div>

            <TypingArea
              text={text}
              typed={typed}
              isCodeMode={mode === 'code'}
              active={active}
              disabled={finished}
              ghostPoints={ghostBest?.points}
              elapsedMs={elapsedMs}
              onStart={() => {
                startTimeRef.current = performance.now();
                setActive(true);
              }}
              onTypeChange={handleTypeChange}
            />

            <LiveKeyboard expected={text[typed.length]} />

            <div className="hints">
              <span>
                <kbd>Esc</kbd> new text
              </span>
              {mode === 'code' && (
                <span>
                  <kbd>Tab</kbd> indent
                </span>
              )}
            </div>
          </>
        )}

        {finished && finalResult && (
          <ResultsSummary
            metrics={finalResult.metrics}
            nickname={nickname || 'Guest'}
            modeLabel={modeLabel}
            xpEarned={finalResult.xpEarned}
            verified={finalResult.verified}
            flagReason={finalResult.flagReason}
            newlyUnlocked={finalResult.newlyUnlocked}
            certificateCode={finalResult.certificateCode}
            onRestart={() => {
              setTyped('');
              setActive(false);
              setFinished(false);
              setElapsedMs(0);
              setFinalResult(null);
              keystrokesRef.current = [];
              ghostPointsRef.current = [];
              startTimeRef.current = null;
              finishTriggeredRef.current = false;
            }}
            onNext={() => buildNewText()}
          />
        )}
      </div>
    </div>
  );
};
