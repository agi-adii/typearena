import React, { useState } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';
import { api } from '../lib/api';

export const SettingsPage: React.FC = () => {
  const {
    nickname,
    serverUrl,
    soundEnabled,
    soundVolume,
    showGhostCaret,
    fontSize,
    theme,
    showKeyboard,
    playerToken,
    setNickname,
    setServerUrl,
    setSoundEnabled,
    setSoundVolume,
    setShowGhostCaret,
    setFontSize,
    setTheme,
    setShowKeyboard,
  } = useSettingsStore();

  const clearHistory = useLocalHistoryStore((s) => s.clearHistory);

  const [nickInput, setNickInput] = useState(nickname);
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [connStatus, setConnStatus] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });
  const [nickMsg, setNickMsg] = useState<string | null>(null);

  const handleSaveNickname = async () => {
    const trimmed = nickInput.trim();
    if (trimmed.length < 2 || trimmed.length > 20) {
      setNickMsg('Nickname must be between 2 and 20 characters.');
      return;
    }
    setNickname(trimmed);
    setNickMsg('Saved on this device');
    try {
      await api.registerPlayer(playerToken, trimmed);
      setNickMsg('Saved, and reserved for you on the race server');
    } catch (err) {
      setNickMsg(`Saved on this device only. The race server said: ${(err as Error).message}`);
    }
  };

  const handleTestConnection = async () => {
    const clean = urlInput.trim().replace(/\/+$/, '');
    setServerUrl(clean);
    setConnStatus({ state: 'testing', message: 'Connecting' });
    try {
      const res = await api.health(clean);
      const lanInfo =
        res.lanIps && res.lanIps.length > 0
          ? ` Its Wi-Fi address is ${res.lanIps.join(', ')}.`
          : '';
      setConnStatus({
        state: 'ok',
        message: `Connected, ${res.playersOnline ?? 0} players online.${lanInfo}`,
      });
    } catch (err) {
      setConnStatus({
        state: 'error',
        message: `Could not reach ${clean}. Make sure the TypeArena server is running and port 4000 is allowed.`,
      });
    }
  };

  const toggle = (label: string, note: string, on: boolean, set: (v: boolean) => void) => (
    <div className="setting">
      <div>
        {label}
        <p>{note}</p>
      </div>
      <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />
    </div>
  );

  return (
    <div className="page settings">
      <h1 className="page-title">Settings</h1>

      <section className="section">
        <h2 className="section-title">Player</h2>
        <div className="stack tight">
          <label htmlFor="nickname" className="soft">
            Nickname, shown in races and on the leaderboard
          </label>
          <div className="row nowrap">
            <input
              id="nickname"
              className="input"
              value={nickInput}
              onChange={(e) => setNickInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSaveNickname()}
              placeholder="2 to 20 characters"
              maxLength={20}
            />
            <button className="btn btn-primary" onClick={handleSaveNickname}>
              Save
            </button>
          </div>
          {nickMsg && (
            <p className="soft" role="status">
              {nickMsg}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Typing</h2>
        <div>
          {toggle('Light theme', 'Dark is the default', theme === 'light', (on) =>
            setTheme(on ? 'light' : 'dark'),
          )}
          {toggle(
            'On-screen keyboard',
            'Lights each key as you press it, red when it is the wrong one',
            showKeyboard,
            setShowKeyboard,
          )}
          {toggle(
            'Race your best',
            'A grey caret moves at the speed of your best run on the same test',
            showGhostCaret,
            setShowGhostCaret,
          )}
          {toggle('Key sounds', 'A click for each key and a different one for mistakes', soundEnabled, setSoundEnabled)}
          {soundEnabled && (
            <div className="setting">
              <label htmlFor="volume">
                Volume
                <p className="num">{Math.round(soundVolume * 100)}%</p>
              </label>
              <input
                id="volume"
                type="range"
                min={0.1}
                max={1}
                step={0.1}
                value={soundVolume}
                onChange={(e) => setSoundVolume(parseFloat(e.target.value))}
              />
            </div>
          )}
          <div className="setting">
            <label htmlFor="font-size">
              Text size
              <p className="num">{fontSize}px</p>
            </label>
            <input
              id="font-size"
              type="range"
              min={20}
              max={40}
              step={1}
              value={fontSize}
              onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Race server</h2>
        <div className="stack tight">
          <label htmlFor="server" className="soft">
            Filled in for you on the website. In the desktop app, enter the address the host gives you.
          </label>
          <div className="row nowrap">
            <input
              id="server"
              className="input"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://192.168.1.25:4000"
            />
            <button className="btn" onClick={handleTestConnection} disabled={connStatus.state === 'testing'}>
              Save and test
            </button>
          </div>
          {connStatus.state !== 'idle' && (
            <p className={connStatus.state === 'error' ? 'negative' : 'soft'} role="status">
              {connStatus.message}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Data</h2>
        <div className="setting">
          <div>
            Clear history on this device
            <p>Removes your tests, XP and key stats. Leaderboard scores stay.</p>
          </div>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => {
              if (window.confirm('Clear all tests, XP and key stats on this device?')) {
                clearHistory();
              }
            }}
          >
            Clear history
          </button>
        </div>
      </section>
    </div>
  );
};
