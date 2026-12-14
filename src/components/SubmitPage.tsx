import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileUp,
  LogOut,
  Send,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  ACCEPTED_TEXT_EXTENSIONS,
  MAX_TEXT_LENGTH,
  readTextFileSafely,
} from '../lib/fileUtils';
import { formatExactTime, formatRelativeTime } from '../lib/formatTime';
import {
  checkIsAdmin,
  deleteMessage,
  fetchMySubmissions,
  isSupabaseConfigured,
  submitUserRequest,
  supabase,
  updatePendingSubmission,
} from '../lib/supabase';
import type { MessageDraft, MessageFormat, MessageRow } from '../types';
import { MessageBody } from './MessageBody';
import { ReaderModal } from './ReaderModal';
import { SetupNotice } from './SetupNotice';

interface SubmitPageProps {
  onNavigateHome: () => void;
  onNavigateAdmin: () => void;
}

type AuthMode = 'register' | 'signin';
type EditorMode = 'write' | 'preview' | 'split';

const EMPTY_SUBMISSION: Omit<MessageDraft, 'is_pinned'> = {
  title: '',
  content: '',
  format: 'code',
  source_filename: null,
};

export function SubmitPage({ onNavigateHome, onNavigateAdmin }: SubmitPageProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [isAdmin, setIsAdmin] = useState(false);

  // Auth form
  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  // Composer state
  const [draft, setDraft] = useState<Omit<MessageDraft, 'is_pinned'>>(EMPTY_SUBMISSION);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // User submissions
  const [submissions, setSubmissions] = useState<MessageRow[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [readerItem, setReaderItem] = useState<MessageRow | null>(null);
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const loadMine = useCallback(async (userId: string) => {
    setLoadingMine(true);
    try {
      const [rows, adminFlag] = await Promise.all([
        fetchMySubmissions(userId),
        checkIsAdmin(userId).catch(() => false),
      ]);
      setSubmissions(rows);
      setIsAdmin(adminFlag);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load your submissions.');
    } finally {
      setLoadingMine(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    void client.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
      if (data.session?.user) {
        void loadMine(data.session.user.id);
      }
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
      if (nextSession?.user) {
        void loadMine(nextSession.user.id);
      } else {
        setSubmissions([]);
        setIsAdmin(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadMine]);

  // Live Realtime updates for the contributor's own submissions (pending -> approved/rejected!)
  useEffect(() => {
    if (!supabase || !session?.user) return;
    const client = supabase;
    const userId = session.user.id;

    const channel = client
      .channel(`my-submissions-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `author_id=eq.${userId}`,
        },
        () => {
          void loadMine(userId);
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [session?.user, loadMine]);

  useEffect(() => {
    if (!actionSuccess) return;
    const timer = window.setTimeout(() => setActionSuccess(null), 6000);
    return () => window.clearTimeout(timer);
  }, [actionSuccess]);

  useEffect(() => {
    if (confirmWithdrawId === null) return;
    const timer = window.setTimeout(() => setConfirmWithdrawId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmWithdrawId]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    setAuthInfo(null);
    setAuthLoading(true);

    try {
      if (authMode === 'register') {
        const cleanName = displayName.trim() || email.trim().split('@')[0] || 'Contributor';
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: cleanName,
            },
            emailRedirectTo: `${window.location.origin}/submit/`,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setAuthInfo(
            'Account created! Check your email inbox for a confirmation link, then sign in here.',
          );
          setAuthMode('signin');
        }
        setPassword('');
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        setPassword('');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setDraft(EMPTY_SUBMISSION);
    setEditingId(null);
  };

  const handleFileSelected = async (file: File) => {
    setActionError(null);
    try {
      const result = await readTextFileSafely(file);
      setDraft((prev) => ({
        ...prev,
        content: result.text,
        source_filename: result.filename,
        format: result.suggestedFormat,
      }));
      setActionSuccess(`Loaded "${result.filename}" into the editor.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not read file.');
    }
  };

  const handleSubmitRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!session?.user) return;
    if (!draft.content.trim()) {
      setActionError('Content cannot be empty.');
      return;
    }
    if (draft.content.length > MAX_TEXT_LENGTH) {
      setActionError(`Content exceeds ${MAX_TEXT_LENGTH.toLocaleString()} characters.`);
      return;
    }

    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    const userDisplayName =
      (session.user.user_metadata?.display_name as string | undefined) ||
      session.user.email?.split('@')[0] ||
      'Member';

    try {
      if (editingId !== null) {
        await updatePendingSubmission(editingId, draft);
        setActionSuccess(`Updated pending submission #${editingId}.`);
        setEditingId(null);
      } else {
        await submitUserRequest(draft, session.user.id, userDisplayName);
        setActionSuccess(
          'Submitted! The admin has been notified — your post will go live on Home once approved.',
        );
      }
      setDraft(EMPTY_SUBMISSION);
      await loadMine(session.user.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (id: number) => {
    if (!session?.user) return;
    setBusyId(id);
    setActionError(null);
    try {
      await deleteMessage(id);
      if (editingId === id) {
        setEditingId(null);
        setDraft(EMPTY_SUBMISSION);
      }
      setConfirmWithdrawId(null);
      await loadMine(session.user.id);
      setActionSuccess(`Withdrew pending submission #${id}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to withdraw submission.');
    } finally {
      setBusyId(null);
    }
  };

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

  if (!authReady) {
    return (
      <section className="card empty-state">
        <div className="muted">Checking account session...</div>
      </section>
    );
  }

  if (!session) {
    return (
      <section className="card auth-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
              {authMode === 'register' ? 'Register to Share' : 'Member Sign In'}
            </h1>
            <p className="muted" style={{ margin: '5px 0 0', fontSize: 13.5 }}>
              Create an account to send code, data, or text requests for admin approval.
            </p>
          </div>
        </div>

        <div className="filter-tabs" role="tablist" aria-label="Account mode" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'register'}
            className={`filter-tab ${authMode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setAuthMode('register');
              setAuthError(null);
            }}
          >
            Register
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'signin'}
            className={`filter-tab ${authMode === 'signin' ? 'active' : ''}`}
            onClick={() => {
              setAuthMode('signin');
              setAuthError(null);
            }}
          >
            Sign In
          </button>
        </div>

        {authError && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{authError}</span>
          </div>
        )}

        {authInfo && (
          <div className="alert alert-accent" role="status">
            <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{authInfo}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {authMode === 'register' && (
            <div className="field">
              <label htmlFor="reg-name">Display Name</label>
              <input
                id="reg-name"
                type="text"
                className="input"
                maxLength={60}
                required
                placeholder="Your name or handle"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="contrib-email">Email</label>
            <input
              id="contrib-email"
              type="email"
              className="input"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="contrib-password">Password</label>
            <input
              id="contrib-password"
              type="password"
              className="input"
              required
              minLength={6}
              autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={authLoading}>
            <UserPlus size={14} />
            <span>
              {authLoading
                ? 'Please wait...'
                : authMode === 'register'
                  ? 'Create Account & Continue'
                  : 'Sign In'}
            </span>
          </button>
        </form>
      </section>
    );
  }

  const charCount = draft.content.length;
  const overLimit = charCount > MAX_TEXT_LENGTH;
  const userLabel =
    (session.user.user_metadata?.display_name as string | undefined) ||
    session.user.email ||
    'Member';

  return (
    <div className="admin-grid">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Share Code &amp; Text</h1>
          <div className="muted" style={{ fontSize: 13 }}>
            Signed in as <strong>{userLabel}</strong> (<span className="mono">{session.user.email}</span>) ·
            Submissions notify the admin and appear on Home once approved
          </div>
        </div>

        <button type="button" className="btn btn-sm" onClick={() => void handleSignOut()}>
          <LogOut size={13} />
          <span>Sign Out</span>
        </button>
      </div>

      {isAdmin && (
        <div className="alert alert-accent">
          <Check size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            You are signed in as the <strong>Admin</strong>. Use the{' '}
            <a
              href="/admin/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateAdmin();
              }}
              style={{ fontWeight: 600 }}
            >
              Admin Console
            </a>{' '}
            to publish directly without approval.
          </div>
        </div>
      )}

      {actionError && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span style={{ flex: 1 }}>{actionError}</span>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="alert alert-accent" role="status">
          <Check size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span style={{ flex: 1 }}>{actionSuccess}</span>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => setActionSuccess(null)}
            aria-label="Dismiss notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <form
        className={`card composer-card ${isDragging ? 'dragging' : ''}`}
        onSubmit={(e) => void handleSubmitRequest(e)}
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepthRef.current += 1;
          setIsDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepthRef.current -= 1;
          if (dragDepthRef.current <= 0) {
            dragDepthRef.current = 0;
            setIsDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFileSelected(file);
        }}
      >
        {isDragging && (
          <div className="drop-overlay">
            <FileUp size={28} />
            <span>Drop text or code file to load into editor</span>
          </div>
        )}

        <div className="composer-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>
              {editingId !== null ? `Editing Pending Request #${editingId}` : 'Request Live Share'}
            </strong>
            {editingId !== null && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setEditingId(null);
                  setDraft(EMPTY_SUBMISSION);
                }}
              >
                <X size={12} /> Cancel Edit
              </button>
            )}
            {draft.source_filename && (
              <span className="badge badge-mono">
                <span>{draft.source_filename}</span>
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, source_filename: null }))}
                  aria-label="Clear attached filename"
                  style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept={`${ACCEPTED_TEXT_EXTENSIONS.join(',')},text/*`}
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelected(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={13} />
              <span>Upload File</span>
            </button>

            <div className="filter-tabs" role="tablist" aria-label="Editor view mode">
              {(['write', 'preview', 'split'] as EditorMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={editorMode === mode}
                  className={`filter-tab ${editorMode === mode ? 'active' : ''}`}
                  onClick={() => setEditorMode(mode)}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="form-row">
          <input
            type="text"
            className="input"
            maxLength={200}
            placeholder="Title (e.g., Sorting Algorithm in TS, API Schema, Study Notes)"
            value={draft.title}
            onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
            aria-label="Submission title"
          />

          <select
            className="select"
            value={draft.format}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, format: e.target.value as MessageFormat }))
            }
            aria-label="Submission format"
          >
            <option value="code">Code / Raw</option>
            <option value="markdown">Markdown</option>
            <option value="plain">Plain Text</option>
          </select>
        </div>

        <div className={editorMode === 'split' ? 'composer-split' : undefined}>
          {editorMode !== 'preview' && (
            <textarea
              className="textarea"
              placeholder="Paste your code, JSON/CSV data, or text here — or drag & drop a file..."
              value={draft.content}
              onChange={(e) => setDraft((prev) => ({ ...prev, content: e.target.value }))}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmitRequest();
                }
              }}
              aria-label="Submission content"
            />
          )}

          {editorMode !== 'write' && (
            <div className="preview-pane" aria-label="Live preview">
              {draft.content.trim() ? (
                <MessageBody
                  content={draft.content}
                  format={draft.format}
                  sourceFilename={draft.source_filename}
                />
              ) : (
                <div className="muted" style={{ fontSize: 13 }}>
                  Live preview appears here.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="composer-footer">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Your post will be queued for single-admin review before appearing on Home.
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span
              className="mono"
              style={{ fontSize: 12, color: overLimit ? 'var(--danger)' : 'var(--text-muted)' }}
            >
              {charCount.toLocaleString()} / {MAX_TEXT_LENGTH.toLocaleString()}
            </span>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !draft.content.trim() || overLimit}
            >
              <Send size={14} />
              <span>
                {submitting
                  ? 'Sending...'
                  : editingId !== null
                    ? 'Update Request'
                    : 'Send for Approval'}
              </span>
            </button>
          </div>
        </div>
      </form>

      <section aria-label="My submissions">
        <div className="section-header">
          <h2 className="section-title">
            <span>My Submissions &amp; Status</span>
            <span className="count-pill">{submissions.length}</span>
          </h2>
        </div>

        {loadingMine ? (
          <div className="card empty-state">
            <div className="muted">Loading your submissions...</div>
          </div>
        ) : submissions.length === 0 ? (
          <div className="card empty-state">
            <div className="muted" style={{ fontSize: 14 }}>
              You haven&apos;t submitted any code or text yet. Send one above and watch its approval status update live here.
            </div>
          </div>
        ) : (
          <div className="feed-list">
            {submissions.map((item) => {
              const busy = busyId === item.id;
              const confirming = confirmWithdrawId === item.id;
              const snippet = item.content.replace(/\s+/g, ' ').trim().slice(0, 140);

              return (
                <div key={item.id} className="card" style={{ padding: '14px 18px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div className="badge-row" style={{ marginBottom: 6 }}>
                        {item.status === 'pending' && (
                          <span className="badge badge-pin">
                            <Clock size={11} /> Pending Admin Approval
                          </span>
                        )}
                        {item.status === 'approved' && (
                          <span className="badge badge-success">
                            <CheckCircle2 size={11} /> Approved · Live on Home
                          </span>
                        )}
                        {item.status === 'rejected' && (
                          <span className="badge badge-danger">
                            <XCircle size={11} /> Declined
                          </span>
                        )}

                        <span className="badge">{item.format}</span>
                        {item.source_filename && (
                          <span className="badge badge-mono">{item.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(item.created_at)}>
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15 }}>
                        {item.title || <span className="muted">(Untitled submission)</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                        {snippet}
                        {item.content.length > 140 ? '…' : ''}
                      </div>
                      {item.admin_note && (
                        <div className="alert alert-pin" style={{ marginTop: 8, padding: '8px 11px', fontSize: 12.5 }}>
                          <strong>Admin note:</strong> {item.admin_note}
                        </div>
                      )}
                    </div>

                    <div className="card-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setReaderItem(item)}
                      >
                        <Eye size={13} />
                        <span>View</span>
                      </button>

                      {item.status === 'approved' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={onNavigateHome}
                        >
                          View on Home
                        </button>
                      )}

                      {item.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setEditingId(item.id);
                              setDraft({
                                title: item.title ?? '',
                                content: item.content,
                                format: item.format,
                                source_filename: item.source_filename,
                              });
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                          >
                            <Edit3 size={13} />
                            <span>Edit</span>
                          </button>

                          {confirming ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                disabled={busy}
                                onClick={() => void handleWithdraw(item.id)}
                              >
                                <Trash2 size={13} />
                                <span>{busy ? 'Removing...' : 'Confirm?'}</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => setConfirmWithdrawId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy}
                              onClick={() => setConfirmWithdrawId(item.id)}
                            >
                              <Trash2 size={13} />
                              <span>Withdraw</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ReaderModal message={readerItem} onClose={() => setReaderItem(null)} />
    </div>
  );
}
