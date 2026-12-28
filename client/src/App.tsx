import React, { useLayoutEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { TopBar } from './app/TopBar';
import { useSettingsStore } from './store/useSettingsStore';
import { HomePage } from './pages/HomePage';
import { PracticePage } from './pages/PracticePage';
import { MultiplayerPage } from './pages/MultiplayerPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { CertificatePage } from './pages/CertificatePage';
import { CheckPage } from './pages/CheckPage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';

export const App: React.FC = () => {
  const theme = useSettingsStore((s) => s.theme);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <HashRouter>
      <div className="app-shell">
        <TopBar />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/practice" element={<PracticePage />} />
            <Route path="/multiplayer" element={<MultiplayerPage />} />
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/certificate" element={<CertificatePage />} />
            <Route path="/check" element={<CheckPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  );
};

export default App;
