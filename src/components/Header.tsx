import { Code2, Home, LogIn, LogOut, MessageCircle, Send, ShieldCheck, UserPlus } from 'lucide-react';

export type AppRoute = 'visitor' | 'chat' | 'login' | 'register' | 'submit' | 'admin';

interface HeaderProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
  onSignOut: () => void;
}

export function Header({
  route,
  onNavigate,
  isAuthenticated,
  isAdmin,
  onSignOut,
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
          <span>ClassCode</span>
        </a>

        <div className="header-actions">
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

          {!isAuthenticated ? (
            <>
              <a
                href="/login/"
                className={`btn btn-sm ${route === 'login' ? 'btn-primary' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('login');
                }}
              >
                <LogIn size={13} />
                <span>Login</span>
              </a>

              <a
                href="/register/"
                className={`btn btn-sm ${route === 'register' ? 'btn-primary' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('register');
                }}
              >
                <UserPlus size={13} />
                <span>Register</span>
              </a>

              <a
                href="/chat/"
                className={`btn btn-sm ${route === 'chat' ? 'btn-primary' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('chat');
                }}
              >
                <MessageCircle size={13} />
                <span>Class Chat</span>
              </a>
            </>
          ) : (
            <>
              {isAdmin ? (
                <a
                  href="/admin/"
                  className={`btn btn-sm ${route === 'admin' ? 'btn-primary' : ''}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('admin');
                  }}
                >
                  <ShieldCheck size={13} />
                  <span>Admin Dashboard</span>
                </a>
              ) : (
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
              )}

              <a
                href="/chat/"
                className={`btn btn-sm ${route === 'chat' ? 'btn-primary' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('chat');
                }}
              >
                <MessageCircle size={13} />
                <span>Class Chat</span>
              </a>

              <button type="button" className="btn btn-sm" onClick={onSignOut}>
                <LogOut size={13} />
                <span>Sign Out</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
