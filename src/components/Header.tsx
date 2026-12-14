import { Lock, Moon, Radio, RefreshCw, Sun, Terminal } from 'lucide-react';
import type { Theme } from '../hooks/useTheme';
import type { RealtimeState } from '../types';

interface HeaderProps {
  route: 'visitor' | 'admin';
  onNavigate: (route: 'visitor' | 'admin') => void;
  theme: Theme;
  onToggleTheme: () => void;
  realtimeState?: RealtimeState;
  onRefresh?: () => void;
}

const STATUS_LABELS: Record<RealtimeState, string> = {
  live: 'Live',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

export function Header({
  route,
  onNavigate,
  theme,
  onToggleTheme,
  realtimeState,
  onRefresh,
}: HeaderProps) {
  return (
    <header className="top-header">
      <div className="header-inner">
        <a
          href="/"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('visitor');
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            <Terminal size={17} />
          </span>
          <span>Text Viewer</span>
        </a>

        <div className="header-actions">
          {realtimeState && (
            <span
              className={`status-pill ${realtimeState === 'live' ? 'live' : ''}`}
              title="Live database subscription status (no redeploy needed for new posts)"
            >
              <span className="status-dot" />
              <span>{STATUS_LABELS[realtimeState]}</span>
            </span>
          )}

          {onRefresh && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefresh}
              title="Sync latest messages"
            >
              <RefreshCw size={13} />
              <span>Sync</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-icon"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {route === 'visitor' ? (
            <a
              href="/admin/"
              className="btn btn-sm"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('admin');
              }}
            >
              <Lock size={13} />
              <span>Admin</span>
            </a>
          ) : (
            <a
              href="/"
              className="btn btn-sm"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('visitor');
              }}
            >
              <Radio size={13} />
              <span>Visitor View</span>
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
