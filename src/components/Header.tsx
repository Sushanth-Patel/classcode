import { Code2, Home, Lock, RefreshCw, Send } from 'lucide-react';
import type { RealtimeState } from '../types';

export type AppRoute = 'visitor' | 'submit' | 'admin';

interface HeaderProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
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
            <Code2 size={18} />
          </span>
          <span>CodeShare</span>
        </a>

        <div className="header-actions">
          {realtimeState && (
            <span
              className={`status-pill ${realtimeState === 'live' ? 'live' : ''}`}
              title="Live database subscription status"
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
              title="Sync latest posts"
            >
              <RefreshCw size={13} />
              <span>Sync</span>
            </button>
          )}

          {route !== 'visitor' && (
            <a
              href="/"
              className="btn btn-sm"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('visitor');
              }}
            >
              <Home size={13} />
              <span>Home</span>
            </a>
          )}

          <a
            href="/submit/"
            className={`btn btn-sm ${route === 'submit' ? 'btn-primary' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate('submit');
            }}
          >
            <Send size={13} />
            <span>Share / Request</span>
          </a>

          <a
            href="/admin/"
            className={`btn btn-sm ${route === 'admin' ? 'btn-primary' : ''}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate('admin');
            }}
          >
            <Lock size={13} />
            <span>Admin</span>
          </a>
        </div>
      </div>
    </header>
  );
}
