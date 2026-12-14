import { useState } from 'react';
import { AlertCircle, LogIn, UserPlus } from 'lucide-react';
import { containsAbusiveLanguage } from '../lib/profanityFilter';
import { isSupabaseConfigured, registerUserInstant, signInUnified, supabase } from '../lib/supabase';
import { PasswordInput } from './PasswordInput';
import { SetupNotice } from './SetupNotice';

interface AuthViewProps {
  initialMode?: 'login' | 'register';
  heading?: string;
  subheading?: string;
  onSuccess?: (isAdmin: boolean) => void;
}

export function AuthView({
  initialMode = 'login',
  heading,
  subheading,
  onSuccess,
}: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    setError(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const trimmedName = displayName.trim();
        if (trimmedName.length < 2 || trimmedName.length > 60) {
          throw new Error('Display name must be between 2 and 60 characters.');
        }
        if (containsAbusiveLanguage(trimmedName)) {
          throw new Error('Abusive or inappropriate words are not allowed in display names.');
        }
        await registerUserInstant(trimmedName, identifier, password);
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
          {heading || (mode === 'login' ? 'Login to ShareClassCode' : 'Register on ShareClassCode')}
        </h1>
        <p className="muted" style={{ margin: '5px 0 0', fontSize: 13.5 }}>
          {subheading ||
            (mode === 'login'
              ? 'Sign in with your account email or admin username.'
              : 'Create one account to submit posts and join Class Chat.')}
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

      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {mode === 'register' && (
          <div className="field">
            <label htmlFor="auth-display-name">Display Name</label>
            <input
              id="auth-display-name"
              type="text"
              className="input"
              minLength={2}
              maxLength={60}
              required
              placeholder="Your username (2-60 characters)"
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
