import { useState } from 'react';
import { AlertCircle, CheckCircle2, LogIn, UserPlus } from 'lucide-react';
import { isSupabaseConfigured, signInUnified, supabase } from '../lib/supabase';
import { PasswordInput } from './PasswordInput';
import { SetupNotice } from './SetupNotice';

interface AuthViewProps {
  initialMode?: 'login' | 'register';
  onSuccess?: (isAdmin: boolean) => void;
}

export function AuthView({ initialMode = 'login', onSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const cleanEmail = identifier.trim();
        const cleanName = displayName.trim() || cleanEmail.split('@')[0] || 'Member';
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { display_name: cleanName },
            emailRedirectTo: `${window.location.origin}/submit/`,
          },
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setInfo(
            'Account created! Please confirm your email from your inbox, then log in.',
          );
          setMode('login');
          setPassword('');
          return;
        }
        setPassword('');
        onSuccess?.(false);
      } else {
        const result = await signInUnified(identifier, password);
        setPassword('');
        onSuccess?.(result.isAdmin);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="card auth-card">
      <div>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
          {mode === 'login' ? 'Login to ClassCode' : 'Register on ClassCode'}
        </h1>
        <p className="muted" style={{ margin: '5px 0 0', fontSize: 13.5 }}>
          {mode === 'login'
            ? 'Sign in with your account email or admin username.'
            : 'Create an account to submit code, data, or text for approval.'}
        </p>
      </div>

      <div className="filter-tabs" role="tablist" aria-label="Authentication mode" style={{ alignSelf: 'flex-start' }}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={`filter-tab ${mode === 'login' ? 'active' : ''}`}
          onClick={() => {
            setMode('login');
            setError(null);
          }}
        >
          Login
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={`filter-tab ${mode === 'register' ? 'active' : ''}`}
          onClick={() => {
            setMode('register');
            setError(null);
          }}
        >
          Register
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {info && (
        <div className="alert alert-accent" role="status">
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{info}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {mode === 'register' && (
          <div className="field">
            <label htmlFor="auth-display-name">Display Name</label>
            <input
              id="auth-display-name"
              type="text"
              className="input"
              maxLength={60}
              required
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="auth-identifier">
            {mode === 'login' ? 'Email or Username' : 'Email'}
          </label>
          <input
            id="auth-identifier"
            type={mode === 'register' ? 'email' : 'text'}
            className="input"
            required
            autoComplete={mode === 'register' ? 'email' : 'username'}
            placeholder={mode === 'login' ? 'Email or username' : 'you@example.com'}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="auth-password">Password</label>
          <PasswordInput
            id="auth-password"
            value={password}
            onChange={setPassword}
            minLength={mode === 'register' ? 6 : 1}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
          />
        </div>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {mode === 'login' ? <LogIn size={14} /> : <UserPlus size={14} />}
          <span>
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Login'
                : 'Register'}
          </span>
        </button>
      </form>
    </section>
  );
}
