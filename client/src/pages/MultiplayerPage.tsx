import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Copy } from 'lucide-react';
import type {
  CodeLanguage,
  Difficulty,
  KeystrokeEvent,
  MultiplayerMode,
  ReactionEmoji,
  TimeDuration,
  WordCount,
} from '@typearena/shared';
import { useMultiplayerStore } from '../store/useMultiplayerStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { TypingArea } from '../components/typing/TypingArea';
import { LiveKeyboard } from '../components/keyboard/LiveKeyboard';
import { ResultCertificateModal } from '../components/typing/ResultCertificateModal';
import { TOUCH, useMediaQuery } from '../hooks/useMediaQuery';
import { useSound } from '../hooks/useSound';

const DIFFICULTIES: { id: Difficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];
const REACTION_EMOJIS: ReactionEmoji[] = ['👏', '🔥', '😂', '😮', '💪', '🎉'];
const PROGRESS_INTERVAL_MS = 95;

/** Kept outside the page: opening another page and coming back must not save the race twice */
let lastRecordedRace: string | null = null;

export const MultiplayerPage: React.FC = () => {
  const { nickname, setNickname } = useSettingsStore();
  const addResult = useLocalHistoryStore((s) => s.addResult);
  const { playCountdownTick } = useSound();
  const isTouch = useMediaQuery(TOUCH);

  const {
    connecting,
    connected,
    registered,
    playerId,
    error,
    room,
    quickMatchQueued,
    reactions,
    tournaments,
    serverTimeOffsetMs,
    connect,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    quickMatch,
    cancelQuickMatch,
    updateSettings,
    setReady,
    startRace,
    rematch,
    sendProgress,
    finishRace,
    sendReaction,
    refreshTournaments,
    createTournament,
    joinTournament,
    startTournament,
    joinTournamentMatch,
  } = useMultiplayerStore();

  const [nickDraft, setNickDraft] = useState(nickname);
  const [joinCode, setJoinCode] = useState('');
  const [qmDifficulty, setQmDifficulty] = useState<Difficulty>('medium');
  const [copied, setCopied] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);

  // Tournament creation form
  const [tourneyName, setTourneyName] = useState('');
  const [tourneySize, setTourneySize] = useState<4 | 8 | 16>(4);
  const [tourneyDiff, setTourneyDiff] = useState<Difficulty>('medium');

  // Race typing state
  const [typed, setTyped] = useState('');
  const keystrokesRef = useRef<KeystrokeEvent[]>([]);
  const raceFinishedSentRef = useRef(false);
  const typedRef = useRef('');
  const progressTimerRef = useRef<number | undefined>(undefined);

  // Certificate modal for multiplayer result
  const [certResult, setCertResult] = useState<{
    wpm: number;
    accuracy: number;
    testedAt: string;
    code: string;
  } | null>(null);

  // Auto-connect if nickname already exists
  useEffect(() => {
    if (nickname.trim().length < 2) return;
    const { registeredAs } = useMultiplayerStore.getState();
    const settingsChanged =
      registeredAs?.nickname !== nickname.trim() ||
      registeredAs?.serverUrl !== useSettingsStore.getState().serverUrl;
    if (!connected || (settingsChanged && !room)) {
      connect();
    }
  }, []);

  // Reset typing buffers whenever a new race starts or room returns to lobby
  useEffect(() => {
    if (room?.status === 'lobby' || room?.status === 'countdown') {
      setTyped('');
      typedRef.current = '';
      keystrokesRef.current = [];
      raceFinishedSentRef.current = false;
    }
  }, [room?.status, room?.code]);

  /** Sends everything typed so far, as the finished race once the text is complete. */
  const sendTyping = () => {
    window.clearTimeout(progressTimerRef.current);
    progressTimerRef.current = undefined;
    const { room: current, serverTimeOffsetMs: offset } = useMultiplayerStore.getState();
    if (current?.status !== 'racing' || keystrokesRef.current.length === 0) return;
    const payload = {
      typedText: typedRef.current,
      keystrokes: keystrokesRef.current,
      elapsedMs: Math.max(1, Date.now() + offset - (current.raceStartedAt ?? Date.now())),
    };
    if (raceFinishedSentRef.current) finishRace(payload);
    else sendProgress(payload);
  };

  useEffect(() => () => window.clearTimeout(progressTimerRef.current), []);

  // What was typed while the connection was down never arrived, perhaps including the finish
  useEffect(() => {
    if (connected) sendTyping();
  }, [connected]);

  // Record finished multiplayer race into local stats once
  useEffect(() => {
    if (room?.status === 'finished' && room.results && playerId) {
      const raceKey = `${room.code}-${room.raceStartedAt}`;
      if (lastRecordedRace === raceKey) return;
      const mine = room.results.find((r) => r.playerId === playerId);
      if (mine) {
        lastRecordedRace = raceKey;
        addResult({
          id: `mp-${Date.now()}`,
          playerId,
          nickname: mine.nickname,
          mode: room.tournamentId ? 'tournament' : 'multiplayer',
          subMode:
            room.settings.mode === 'time'
              ? `${room.settings.duration}s`
              : room.settings.mode === 'words'
                ? `${room.settings.wordCount}w`
                : room.settings.mode,
          difficulty: room.settings.difficulty,
          wpm: mine.wpm,
          rawWpm: mine.rawWpm,
          accuracy: mine.accuracy,
          consistency: mine.consistency,
          correctChars: mine.correctChars,
          incorrectChars: mine.incorrectChars,
          durationMs: mine.finishTimeMs,
          createdAt: new Date().toISOString(),
          xpEarned: mine.xpEarned,
          roomId: room.code,
          rank: mine.rank,
          verified: mine.verified,
          flagReason: mine.flagReason,
          certificateCode: mine.certificateCode,
        });
      }
    }
  }, [room?.status, room?.results, room?.code, room?.raceStartedAt, playerId, addResult]);

  // Countdown tick display + audio cues
  useEffect(() => {
    if (room?.status !== 'countdown' || !room.countdownEndsAt) {
      setCountdownSec(null);
      return;
    }
    let lastBeep: number | null = null;
    const id = window.setInterval(() => {
      const approxServerNow = Date.now() + serverTimeOffsetMs;
      const remMs = (room.countdownEndsAt ?? 0) - approxServerNow;
      const sec = Math.max(0, Math.ceil(remMs / 1000));
      setCountdownSec(sec);
      if (sec !== lastBeep && sec > 0 && sec <= 3) {
        lastBeep = sec;
        playCountdownTick(false);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [room?.status, room?.countdownEndsAt, serverTimeOffsetMs, playCountdownTick]);

  // In a tournament match, how long the opponent still has before this player may start alone
  const opponentHere = (room?.players.filter((p) => p.connected).length ?? 0) >= 2;
  const soloStartAt =
    room?.status === 'lobby' && !opponentHere ? room.soloStartAt : undefined;
  const [soloWaitSec, setSoloWaitSec] = useState(0);
  useEffect(() => {
    if (!soloStartAt) {
      setSoloWaitSec(0);
      return;
    }
    const update = () =>
      setSoloWaitSec(
        Math.max(0, Math.ceil((soloStartAt - Date.now() - serverTimeOffsetMs) / 1000)),
      );
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [soloStartAt, serverTimeOffsetMs]);

  // Play GO sound when race transitions to racing
  useEffect(() => {
    if (room?.status === 'racing') {
      playCountdownTick(true);
    }
  }, [room?.status, playCountdownTick]);

  const myPlayer = useMemo(
    () => room?.players.find((p) => p.playerId === playerId) ?? null,
    [room, playerId],
  );

  const isSpectator = useMemo(
    () => Boolean(room?.spectators.some((s) => s.playerId === playerId)),
    [room, playerId],
  );

  const isHost = Boolean(room && playerId && room.hostId === playerId);

  const handleConnectWithNick = async () => {
    const clean = nickDraft.trim();
    if (clean.length < 2) return;
    setNickname(clean);
    await connect();
  };

  const handleRaceTypeChange = (nextTyped: string, ev: KeystrokeEvent) => {
    if (!room || room.status !== 'racing' || isSpectator || raceFinishedSentRef.current) {
      return;
    }
    keystrokesRef.current.push(ev);
    typedRef.current = nextTyped;
    setTyped(nextTyped);

    if (nextTyped.length >= room.text.length) {
      raceFinishedSentRef.current = true;
      sendTyping();
    } else if (progressTimerRef.current === undefined) {
      // Keys pressed meanwhile go along, so the last ones before a pause or the end still count
      progressTimerRef.current = window.setTimeout(sendTyping, PROGRESS_INTERVAL_MS);
    }
  };

  const copyRoomCode = () => {
    if (!room) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(room.code).catch(() => {});
    } else {
      // Browsers hide the clipboard API on plain-http LAN addresses
      const field = document.createElement('textarea');
      field.value = room.code;
      document.body.appendChild(field);
      field.select();
      document.execCommand('copy');
      field.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const racing = room?.status === 'racing';
  const locked = !isHost || room?.status !== 'lobby';

  return (
    <div className="page">
      {!room && (
        <div className="page-head">
          <div>
            <h1 className="page-title">Race other typists</h1>
            <p className="page-sub">Same text, same start, up to 10 players in a room</p>
          </div>
          {nickname && (
            <div className="row soft">
              {connected && registered
                ? `Connected as ${nickname}`
                : connecting
                  ? 'Connecting, this can take a few seconds'
                  : 'Not connected'}
              {!connected && !connecting && (
                <button className="btn btn-sm" onClick={() => connect()}>
                  Reconnect
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="notice bad" role="alert">
          {error}
          <button className="btn btn-quiet btn-sm" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      {(!registered || !connected) && !room && (
        <div className="stack tight settings">
          <label htmlFor="race-nickname" className="soft">
            Choose the nickname other players will see
          </label>
          <div className="row nowrap">
            <input
              id="race-nickname"
              className="input"
              value={nickDraft}
              onChange={(e) => setNickDraft(e.target.value)}
              placeholder="Nickname"
              maxLength={20}
              onKeyDown={(e) => e.key === 'Enter' && !connecting && handleConnectWithNick()}
            />
            <button className="btn btn-primary" onClick={handleConnectWithNick} disabled={connecting}>
              {connecting ? 'Connecting' : 'Connect'}
            </button>
          </div>
        </div>
      )}

      {registered && connected && !room && (
        <>
          <div className="hub">
            <div className="panel stack">
              <h2 className="section-title">Race a friend</h2>
              <p className="soft">One of you creates a room, the other enters its code</p>
              <div>
                <button className="btn btn-primary" onClick={() => createRoom({ isPrivate: true })}>
                  Create room
                </button>
              </div>
              <label htmlFor="room-code" className="or">
                Have a code?
              </label>
              <input
                id="room-code"
                className="input code-input"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                onKeyDown={(e) =>
                  e.key === 'Enter' && joinCode.trim().length === 6 && joinRoom(joinCode, false)
                }
                placeholder="6-character code"
                autoComplete="off"
                spellCheck={false}
              />
              <div className="row">
                <button
                  className="btn"
                  disabled={joinCode.trim().length !== 6}
                  onClick={() => joinRoom(joinCode, false)}
                >
                  Join race
                </button>
                <button
                  className="btn btn-quiet"
                  disabled={joinCode.trim().length !== 6}
                  onClick={() => joinRoom(joinCode, true)}
                >
                  Watch only
                </button>
              </div>
            </div>

            <div className="panel stack">
              <h2 className="section-title">Race anyone</h2>
              <p className="soft">Pairs you with the next player looking for the same difficulty</p>
              <div className="options" role="group" aria-label="Difficulty">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.id}
                    className={`option ${qmDifficulty === d.id ? 'active' : ''}`}
                    aria-pressed={qmDifficulty === d.id}
                    onClick={() => setQmDifficulty(d.id)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div className="push">
                {quickMatchQueued ? (
                  <button className="btn" onClick={cancelQuickMatch}>
                    Looking for a player, cancel
                  </button>
                ) : (
                  <button className="btn" onClick={() => quickMatch(qmDifficulty)}>
                    Find a race
                  </button>
                )}
              </div>
            </div>
          </div>

          <section className="section">
            <div className="between">
              <div>
                <h2 className="section-title">Knockout tournaments</h2>
                <p className="soft">Lose once and you are out. Winners move on automatically.</p>
              </div>
              <button className="btn btn-quiet btn-sm" onClick={refreshTournaments}>
                Refresh
              </button>
            </div>

            <div className="row tourney-form">
              <input
                className="input"
                aria-label="Tournament name"
                value={tourneyName}
                onChange={(e) => setTourneyName(e.target.value)}
                placeholder="Tournament name"
              />
              <select
                className="select"
                aria-label="Tournament size"
                value={tourneySize}
                onChange={(e) => setTourneySize(Number(e.target.value) as 4 | 8 | 16)}
              >
                <option value={4}>4 players</option>
                <option value={8}>8 players</option>
                <option value={16}>16 players</option>
              </select>
              <select
                className="select"
                aria-label="Tournament difficulty"
                value={tourneyDiff}
                onChange={(e) => setTourneyDiff(e.target.value as Difficulty)}
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              <button
                className="btn"
                onClick={() => createTournament(tourneyName, tourneySize, tourneyDiff)}
              >
                Create tournament
              </button>
            </div>

            {tournaments.length === 0 ? (
              <p className="soft">No tournaments yet</p>
            ) : (
              tournaments.map((t) => {
                const joined = t.participants.some((p) => p.playerId === playerId);
                return (
                  <div key={t.id} className="panel stack">
                    <div className="between">
                      <div>
                        <h3 className="section-title">{t.name}</h3>
                        <p className="soft num">
                          {t.participants.length} of {t.maxPlayers} players, {t.difficulty}, {t.status}
                          {t.championNickname && (
                            <span className="accent">. Won by {t.championNickname}</span>
                          )}
                        </p>
                      </div>
                      <div className="row">
                        {t.status === 'open' && !joined && (
                          <button className="btn btn-sm" onClick={() => joinTournament(t.id)}>
                            Join
                          </button>
                        )}
                        {t.status === 'open' && t.hostId === playerId && t.participants.length >= 2 && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => startTournament(t.id)}
                          >
                            Start tournament
                          </button>
                        )}
                      </div>
                    </div>

                    {t.rounds.length > 0 && (
                      <div className="rounds">
                        {t.rounds.map((matches, rIdx) => (
                          <div key={rIdx} className="round stack tight">
                            <span className="muted">
                              {rIdx === t.rounds.length - 1 ? 'Final' : `Round ${rIdx + 1}`}
                            </span>
                            {matches.map((m) => {
                              const mine =
                                m.playerA?.playerId === playerId || m.playerB?.playerId === playerId;
                              return (
                                <div key={m.id} className={`match stack tight ${mine ? 'mine' : ''}`}>
                                  {[m.playerA, m.playerB].map((p, i) => (
                                    <div key={i} className={p && m.winnerId === p.playerId ? 'won' : ''}>
                                      <span>{p?.nickname ?? 'Open slot'}</span>
                                      {p?.wpm !== undefined && (
                                        <span className="num">{Math.round(p.wpm)}</span>
                                      )}
                                    </div>
                                  ))}
                                  {m.status === 'ready' && mine && (
                                    <button
                                      className="btn btn-primary btn-sm"
                                      onClick={() => joinTournamentMatch(t.id, m.id)}
                                    >
                                      Go to match
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </>
      )}

      {room && (
        <>
          <h1 className="sr-only">Race room {room.code}</h1>
          <div className="stack tight">
            <div className="between">
              <button className="room-code" onClick={copyRoomCode} title="Copy room code">
                {room.code} <Copy />
              </button>
              <div className="row">
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    className="react-btn"
                    onClick={() => sendReaction(em)}
                    aria-label={`Send ${em}`}
                  >
                    {em}
                  </button>
                ))}
                <button className="btn btn-sm" onClick={leaveRoom}>
                  Leave room
                </button>
              </div>
            </div>
            <div className="reactions" aria-live="polite">
              {copied && <span className="accent">Code copied</span>}
              {reactions.length > 0
                ? reactions.map((r) => (
                    <span key={r.id}>
                      {r.emoji} {r.nickname}
                    </span>
                  ))
                : !copied && (
                    <span className="num">
                      {isSpectator
                        ? 'You are watching this race'
                        : room.status === 'lobby'
                          ? 'Share this code with the players you want to race'
                          : `${room.players.length} ${room.players.length === 1 ? 'player' : 'players'}`}
                      {room.spectators.length > 0 && `, ${room.spectators.length} watching`}
                    </span>
                  )}
            </div>
          </div>

          {room.status === 'countdown' && (
            <div className="countdown" role="status">
              <span className="soft">Hands on the keys</span>
              <b>{countdownSec ?? 3}</b>
            </div>
          )}

          {(room.status === 'lobby' || (room.status === 'countdown' && !isTouch)) && (
            <div className="lobby">
              <section className="section">
                <h2 className="section-title">
                  Players{' '}
                  <span className="muted num">
                    {room.players.length} of {room.settings.maxPlayers}
                  </span>
                </h2>
                <div>
                  {room.players.map((p) => (
                    <div key={p.playerId} className="player">
                      <span>
                        <b className={p.playerId === playerId ? 'accent' : ''}>{p.nickname}</b>{' '}
                        <span className="muted">
                          Level {p.level}
                          {p.isHost && ', host'}
                          {!p.connected && ', reconnecting'}
                        </span>
                      </span>
                      <span className={p.isReady ? '' : 'muted'}>{p.isReady ? 'Ready' : 'Not ready'}</span>
                    </div>
                  ))}
                </div>
                {!isSpectator && room.status === 'lobby' && (
                  <div className="row">
                    <button
                      className={`btn ${myPlayer?.isReady ? '' : 'btn-primary'}`}
                      onClick={() => setReady(!myPlayer?.isReady)}
                    >
                      {myPlayer?.isReady ? 'Not ready' : "I'm ready"}
                    </button>
                    {isHost && (
                      <button
                        className={`btn ${myPlayer?.isReady ? 'btn-primary' : ''}`}
                        onClick={startRace}
                        disabled={soloWaitSec > 0}
                      >
                        Start race
                      </button>
                    )}
                  </div>
                )}
                {isHost && soloStartAt && (
                  <p className="soft num">
                    {soloWaitSec > 0
                      ? `Waiting for your opponent. You can start alone in ${Math.floor(soloWaitSec / 60)}:${String(soloWaitSec % 60).padStart(2, '0')}`
                      : 'Your opponent has not joined. You can start alone'}
                  </p>
                )}
              </section>

              <section className="panel stack">
                <h2 className="section-title">
                  Race settings {!isHost && <span className="muted">set by the host</span>}
                </h2>
                <label className="field">
                  Text
                  <select
                    className="select"
                    disabled={locked}
                    value={room.settings.mode}
                    onChange={(e) => updateSettings({ mode: e.target.value as MultiplayerMode })}
                  >
                    <option value="words">Words</option>
                    <option value="time">Timed</option>
                    <option value="quotes">Quote</option>
                    <option value="code">Code</option>
                  </select>
                </label>
                {room.settings.mode === 'time' && (
                  <label className="field">
                    Time
                    <select
                      className="select"
                      disabled={locked}
                      value={room.settings.duration}
                      onChange={(e) =>
                        updateSettings({ duration: Number(e.target.value) as TimeDuration })
                      }
                    >
                      {[15, 30, 60, 120].map((n) => (
                        <option key={n} value={n}>
                          {n} seconds
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {room.settings.mode === 'words' && (
                  <label className="field">
                    Length
                    <select
                      className="select"
                      disabled={locked}
                      value={room.settings.wordCount}
                      onChange={(e) =>
                        updateSettings({ wordCount: Number(e.target.value) as WordCount })
                      }
                    >
                      {[10, 25, 50, 100].map((n) => (
                        <option key={n} value={n}>
                          {n} words
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {room.settings.mode === 'code' && (
                  <label className="field">
                    Language
                    <select
                      className="select"
                      disabled={locked}
                      value={room.settings.codeLanguage}
                      onChange={(e) =>
                        updateSettings({ codeLanguage: e.target.value as CodeLanguage })
                      }
                    >
                      <option value="javascript">JavaScript</option>
                      <option value="python">Python</option>
                      <option value="c">C</option>
                      <option value="cpp">C++</option>
                      <option value="java">Java</option>
                    </select>
                  </label>
                )}
                <label className="field">
                  Difficulty
                  <select
                    className="select"
                    disabled={locked}
                    value={room.settings.difficulty}
                    onChange={(e) => updateSettings({ difficulty: e.target.value as Difficulty })}
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Room size
                  <select
                    className="select"
                    disabled={locked}
                    value={room.settings.maxPlayers}
                    onChange={(e) => updateSettings({ maxPlayers: Number(e.target.value) })}
                  >
                    {[2, 4, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} players
                      </option>
                    ))}
                  </select>
                </label>
              </section>
            </div>
          )}

          {racing && (
            <>
              <div>
                {[...room.players]
                  .sort((a, b) => a.rank - b.rank)
                  .map((p) => {
                    const me = p.playerId === playerId;
                    return (
                      <div key={p.playerId} className="racer">
                        <span className="muted">{p.rank}</span>
                        <b className={me ? 'accent' : ''}>{p.nickname}</b>
                        <div
                          className={`track ${me ? 'me' : ''}`}
                          role="progressbar"
                          aria-label={`${p.nickname} progress`}
                          aria-valuenow={p.progress}
                        >
                          <div style={{ transform: `scaleX(${p.progress / 100})` }} />
                        </div>
                        <span className="right">{Math.round(p.wpm)} wpm</span>
                        <span className="right muted">
                          {!p.connected ? 'Left' : p.finished ? 'Done' : `${p.progress}%`}
                        </span>
                      </div>
                    );
                  })}
              </div>

              {isSpectator && <p className="passage">{room.text}</p>}
            </>
          )}

          {/* On a phone it is there from the countdown on: only a tap can open the keyboard, which
              then stays open for the start */}
          {!isSpectator && (racing || (isTouch && room.status === 'countdown')) && (
            <div className="stack">
              <TypingArea
                text={racing ? room.text : 'Get ready, the text to type appears here'}
                typed={typed}
                isCodeMode={racing && room.settings.mode === 'code'}
                active={racing}
                waiting={!racing}
                disabled={racing && Boolean(myPlayer?.finished)}
                onTypeChange={handleRaceTypeChange}
              />
              {racing && <LiveKeyboard expected={room.text[typed.length]} />}
            </div>
          )}

          {room.status === 'finished' && room.results && (
            <section className="section">
              <div className="between">
                <h2 className="page-title">
                  {room.results[0]
                    ? room.results[0].playerId === playerId
                      ? 'You won'
                      : `${room.results[0].nickname} won`
                    : 'Race over'}
                </h2>
                <div className="row">
                  <button className="btn btn-primary" onClick={rematch}>
                    Race again
                  </button>
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Place</th>
                      <th>Player</th>
                      <th className="right">WPM</th>
                      <th className="right wide">Raw</th>
                      <th className="right">Accuracy</th>
                      <th className="right wide">Consistency</th>
                      <th className="right wide">Time</th>
                      <th className="right wide">XP</th>
                      <th className="right">
                        <span className="sr-only">Certificate</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {room.results.map((r) => (
                      <tr key={r.playerId} className={r.playerId === playerId ? 'me' : ''}>
                        <td>{r.rank}</td>
                        <td className="strong">{r.nickname}</td>
                        <td className="right speed">{Math.round(r.wpm)}</td>
                        <td className="right wide">{Math.round(r.rawWpm)}</td>
                        <td className="right">{r.accuracy.toFixed(1)}%</td>
                        <td className="right wide">{Math.round(r.consistency)}%</td>
                        <td className="right wide">{(r.finishTimeMs / 1000).toFixed(1)}s</td>
                        <td className="right wide">+{r.xpEarned}</td>
                        <td className="right">
                          {!r.verified ? (
                            <span className="negative" title={r.flagReason}>
                              Not counted
                            </span>
                          ) : (
                            r.playerId === playerId &&
                            r.wpm > 0 && (
                              <button
                                className="btn btn-quiet btn-sm"
                                aria-label="Certificate"
                                onClick={() =>
                                  setCertResult({
                                    wpm: r.wpm,
                                    accuracy: r.accuracy,
                                    testedAt: new Date().toISOString(),
                                    code: r.certificateCode,
                                  })
                                }
                              >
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
            </section>
          )}
        </>
      )}

      {certResult && (
        <ResultCertificateModal
          open={Boolean(certResult)}
          onClose={() => setCertResult(null)}
          nickname={nickname || 'Player'}
          wpm={certResult.wpm}
          accuracy={certResult.accuracy}
          testedAt={certResult.testedAt}
          certificateCode={certResult.code}
        />
      )}
    </div>
  );
};
