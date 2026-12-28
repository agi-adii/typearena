import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { getLevelFromXp } from '@typearena/shared';
import { Logo } from '../components/Logo';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';

const NAV_ITEMS = [
  { to: '/', label: 'Test' },
  { to: '/practice', label: 'Practice' },
  { to: '/multiplayer', label: 'Race' },
  { to: '/leaderboard', label: 'Leaderboard' },
  { to: '/certificate', label: 'Certificate' },
  { to: '/stats', label: 'Stats' },
  { to: '/settings', label: 'Settings' },
];

export const TopBar: React.FC = () => {
  const nickname = useSettingsStore((s) => s.nickname);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const xp = useLocalHistoryStore((s) => s.xp);
  const nextTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    <header className="topbar">
      <Link to="/" className="wordmark">
        <Logo />
      </Link>

      <nav className="topnav" aria-label="Main">
        {NAV_ITEMS.map(({ to, label }) => (
          <NavLink key={to} to={to} end={to === '/'}>
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="topbar-end">
        <Link to={nickname ? '/stats' : '/settings'} className="topbar-link">
          {nickname || 'Set a nickname'}
          <span className="topbar-level">Level {getLevelFromXp(xp).level}</span>
        </Link>
        <button
          className="icon-btn"
          onClick={() => setTheme(nextTheme)}
          aria-label={`Switch to ${nextTheme} theme`}
          title={`Switch to ${nextTheme} theme`}
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
        </button>
      </div>
    </header>
  );
};
