import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Award, ChartLine, Flag, Keyboard, Moon, Settings, Sun, Target, Trophy } from 'lucide-react';
import { getLevelFromXp } from '@typearena/shared';
import { Logo } from '../components/Logo';
import { useSettingsStore } from '../store/useSettingsStore';
import { useLocalHistoryStore } from '../store/useLocalHistoryStore';

const NAV_ITEMS = [
  { to: '/', label: 'Test', Icon: Keyboard },
  { to: '/practice', label: 'Practice', Icon: Target },
  { to: '/multiplayer', label: 'Race', Icon: Flag },
  { to: '/leaderboard', label: 'Leaderboard', Icon: Trophy },
  { to: '/certificate', label: 'Certificate', Icon: Award },
  { to: '/stats', label: 'Stats', Icon: ChartLine },
  { to: '/settings', label: 'Settings', Icon: Settings },
];

export const TopBar: React.FC = () => {
  const nickname = useSettingsStore((s) => s.nickname);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const xp = useLocalHistoryStore((s) => s.xp);
  const nextTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    <header className="topbar">
      <div className="topbar-keys" aria-hidden>
        <span />
        <span />
      </div>
      <div className="topbar-glass">
        <Link to="/" className="wordmark">
          <Logo />
        </Link>

        <nav className="topnav" aria-label="Main">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <Icon aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-end">
          <Link to={nickname ? '/stats' : '/settings'} className="topbar-link">
            <span className="topbar-name">{nickname || 'Set a nickname'}</span>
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
      </div>
    </header>
  );
};
