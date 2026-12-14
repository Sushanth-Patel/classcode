import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileUp,
  LogOut,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  ACCEPTED_TEXT_EXTENSIONS,
  copyTextToClipboard,
  MAX_TEXT_LENGTH,
  readTextFileSafely,
} from '../lib/fileUtils';
import { formatExactTime, formatRelativeTime } from '../lib/formatTime';
import {
  checkIsAdmin,
  deleteMessage,
  fetchAdminMessagesPage,
  fetchPendingSubmissions,
  fetchTrafficStats,
  isSupabaseConfigured,
  publishAdminMessage,
  reviewSubmission,
  supabase,
  toggleMessagePin,
  updateMessage,
} from '../lib/supabase';
import type {
  MessageDraft,
  MessageFormat,
  MessageRow,
  MessageStatus,
  TrafficStats,
} from '../types';
import { MessageBody } from './MessageBody';
import { ReaderModal } from './ReaderModal';
import { SetupNotice } from './SetupNotice';
import { TrafficMonitor } from './TrafficMonitor';

interface AdminPageProps {
  pinnedMessage: MessageRow | null;
  onRefreshPublicFeed: () => Promise<void>;
  onNavigateSubmit: () => void;
}

type EditorMode = 'write' | 'preview' | 'split';
type StatusFilter = 'all' | MessageStatus;

const EMPTY_DRAFT: MessageDraft = {
  title: '',
  content: '',
  format: 'code',
  source_filename: null,
  is_pinned: false,
};

export function AdminPage({
  pinnedMessage,
  onRefreshPublicFeed,
  onNavigateSubmit,
}: AdminPageProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState<boolean>(false);

  // Sign-in form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Admin data
  const [allMessages, setAllMessages] = useState<MessageRow[]>([]);
  const [pendingQueue, setPendingQueue] = useState<MessageRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Traffic stats
  const [trafficStats, setTrafficStats] = useState<TrafficStats | null>(null);
  const [loadingTraffic, setLoadingTraffic] = useState(false);

  // Composer state
  const [draft, setDraft] = useState<MessageDraft>(EMPTY_DRAFT);
  const [editingRow, setEditingRow] = useState<MessageRow | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);

  // Queue / manager controls
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [busyRowId, setBusyRowId] = useState<number | null>(null);
  const [readerItem, setReaderItem] = useState<MessageRow | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const initialAdminLoadRef = useRef(false);

  const loadTraffic = useCallback(async () => {
    setLoadingTraffic(true);
    try {
      const stats = await fetchTrafficStats(30, 12);
      setTrafficStats(stats);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load traffic monitor.');
    } finally {
      setLoadingTraffic(false);
    }
  }, []);

  const loadAdminMessages = useCallback(async () => {
    setLoadingList(true);
    try {
      const [pending, page] = await Promise.all([
        fetchPendingSubmissions(),
        fetchAdminMessagesPage(undefined, 40),
      ]);
      setPendingQueue(pending);
      setAllMessages(page.items);
      setHasMore(page.hasMore);
      initialAdminLoadRef.current = true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load admin posts.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  const verifyAdmin = useCallback(
    async (userId: string) => {
      setCheckingAdmin(true);
      try {
        const ok = await checkIsAdmin(userId);
        setIsAdmin(ok);
        if (ok) {
          await Promise.all([loadAdminMessages(), loadTraffic()]);
        }
      } catch (err) {
        setIsAdmin(false);
        setAuthError(err instanceof Error ? err.message : 'Unable to verify admin privileges.');
      } finally {
        setCheckingAdmin(false);
      }
    },
    [loadAdminMessages, loadTraffic],
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    void client.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
      if (data.session?.user) {
        void verifyAdmin(data.session.user.id);
      } else {
        setIsAdmin(null);
      }
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
      if (nextSession?.user) {
        void verifyAdmin(nextSession.user.id);
      } else {
        setIsAdmin(null);
      }
    });

    return () => subscription.unsubscribe();
  }, [verifyAdmin]);

  // Live Realtime alerts for incoming user submissions and live traffic ticks
  useEffect(() => {
    if (!supabase || !isAdmin) return;
    const client = supabase;

    const channel = client
      .channel('classcode-admin-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const row = payload.new as MessageRow;
            if (row.status === 'pending' && initialAdminLoadRef.current) {
              setLiveAlert(
                `New approval request from ${row.author_name || 'Member'}: "${
                  row.title || row.source_filename || row.content.slice(0, 48)
                }"`,
              );
            }
          }
          void loadAdminMessages();
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'page_visits' },
        () => {
          void loadTraffic();
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [isAdmin, loadAdminMessages, loadTraffic]);

  useEffect(() => {
    if (!actionSuccess) return;
    const timer = window.setTimeout(() => setActionSuccess(null), 5000);
    return () => window.clearTimeout(timer);
  }, [actionSuccess]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore || allMessages.length === 0) return;
    const lastId = allMessages[allMessages.length - 1].id;
    setLoadingMore(true);
    try {
      const page = await fetchAdminMessagesPage(lastId, 40);
      setAllMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...page.items.filter((m) => !seen.has(m.id))];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load older posts.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setDraft(EMPTY_DRAFT);
    setEditingRow(null);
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

  const handleSave = async (opts?: { andApprove?: boolean }) => {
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

    try {
      if (editingRow) {
        await updateMessage(editingRow.id, draft);
        if (opts?.andApprove) {
          await reviewSubmission(editingRow.id, 'approved', session.user.id, {
            isPinned: draft.is_pinned,
          });
          setActionSuccess(`Edited & approved post #${editingRow.id} live on Home.`);
        } else {
          setActionSuccess(`Updated post #${editingRow.id}.`);
        }
        setEditingRow(null);
      } else {
        await publishAdminMessage(draft, session.user.id, 'Admin');
        setActionSuccess('Published live! Visitors on Home see this immediately without redeploying.');
      }

      setDraft(EMPTY_DRAFT);
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save post.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (row: MessageRow) => {
    setEditingRow(row);
    setDraft({
      title: row.title ?? '',
      content: row.content,
      format: row.format,
      source_filename: row.source_filename,
      is_pinned: row.is_pinned,
    });
    setActionError(null);
    setActionSuccess(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApprove = async (row: MessageRow, pinToSpotlight = false) => {
    if (!session?.user) return;
    setBusyRowId(row.id);
    setActionError(null);
    try {
      await reviewSubmission(row.id, 'approved', session.user.id, {
        isPinned: pinToSpotlight,
      });
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(
        `Approved "${row.title || row.source_filename || `#${row.id}`}" — now live on Home!`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to approve submission.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleReject = async (row: MessageRow) => {
    if (!session?.user) return;
    setBusyRowId(row.id);
    setActionError(null);
    try {
      await reviewSubmission(row.id, 'rejected', session.user.id, {
        adminNote: rejectNote.trim() || undefined,
      });
      setRejectingId(null);
      setRejectNote('');
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(`Declined submission #${row.id}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reject submission.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleTogglePin = async (row: MessageRow) => {
    setBusyRowId(row.id);
    setActionError(null);
    try {
      await toggleMessagePin(row.id, !row.is_pinned);
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(row.is_pinned ? 'Removed spotlight pin.' : 'Pinned post to spotlight.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update pin status.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyRowId(id);
    setActionError(null);
    try {
      await deleteMessage(id);
      if (editingRow?.id === id) {
        setEditingRow(null);
        setDraft(EMPTY_DRAFT);
      }
      setConfirmDeleteId(null);
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(`Deleted post #${id}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete post.');
    } finally {
      setBusyRowId(null);
    }
  };

  const filteredMessages = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return allMessages.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return `${m.title ?? ''}\n${m.source_filename ?? ''}\n${m.author_name ?? ''}\n${m.content}`
        .toLowerCase()
        .includes(q);
    });
  }, [allMessages, filterText, statusFilter]);

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

  if (!authReady) {
    return (
      <section className="card empty-state">
        <div className="muted">Checking admin session...</div>
      </section>
    );
  }

  if (!session) {
    return (
      <section className="card auth-card">
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Admin Sign In — ClassCode</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 13.5 }}>
            Only the single ClassCode administrator can publish directly, approve submissions, edit posts, and view
            traffic analytics.
          </p>
        </div>

        {authError && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{authError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSignIn(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label htmlFor="admin-email">Admin Email</label>
            <input
              id="admin-email"
              type="email"
              className="input"
              required
              autoComplete="email"
              placeholder="admin@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              type="password"
              className="input"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={authLoading}>
            {authLoading ? 'Signing in...' : 'Sign In to Admin Dashboard'}
          </button>
        </form>

        <div className="muted" style={{ fontSize: 13 }}>
          Want to submit code or text as a community member?{' '}
          <a
            href="/submit/"
            onClick={(e) => {
              e.preventDefault();
              onNavigateSubmit();
            }}
          >
            Register &amp; Request here
          </a>
          .
        </div>
      </section>
    );
  }

  if (checkingAdmin && isAdmin === null) {
    return (
      <section className="card empty-state">
        <div className="muted">Verifying single-admin authorization...</div>
      </section>
    );
  }

  if (isAdmin === false) {
    const grantSql = `insert into public.admin_users (user_id, label)
values ('${session.user.id}', '${(session.user.email ?? 'admin').replace(/'/g, "''")}')
on conflict do nothing;`;

    return (
      <section className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="alert alert-error">
          <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Admin Access Restricted</strong>
            <div style={{ marginTop: 4 }}>
              Signed in as <code className="mono">{session.user.email}</code>. Only the single site administrator can
              access the Admin Dashboard. To submit code or text for approval, use{' '}
              <strong>Share / Request</strong>.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={onNavigateSubmit}>
            <Send size={14} />
            <span>Go to Share / Request</span>
          </button>

          <button type="button" className="btn" onClick={() => void handleSignOut()}>
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>

        <details style={{ fontSize: 13 }} className="muted">
          <summary style={{ cursor: 'pointer', fontWeight: 500 }}>
            Site owner first-time admin setup (if no admin exists yet)
          </summary>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              Run this in Supabase SQL Editor to claim the single admin slot (enforced at 1 row by Postgres):
            </div>
            <pre className="setup-code">{grantSql}</pre>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  void copyTextToClipboard(grantSql).then((ok) => {
                    if (!ok) return;
                    setCopiedSql(true);
                    window.setTimeout(() => setCopiedSql(false), 1600);
                  });
                }}
              >
                {copiedSql ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={checkingAdmin}
                onClick={() => void verifyAdmin(session.user.id)}
              >
                <RefreshCw size={13} />
                <span>Re-check Admin Status</span>
              </button>
            </div>
          </div>
        </details>
      </section>
    );
  }

  const charCount = draft.content.length;
  const overLimit = charCount > MAX_TEXT_LENGTH;

  return (
    <div className="admin-grid">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={20} style={{ color: 'var(--accent)' }} />
            <span>ClassCode Admin Dashboard</span>
          </h1>
          <div className="muted" style={{ fontSize: 13 }}>
            Single Admin (<span className="mono">{session.user.email}</span>) · Publish live, moderate requests,
            edit any post, and monitor traffic
          </div>
        </div>

        <button type="button" className="btn btn-sm" onClick={() => void handleSignOut()}>
          <LogOut size={13} />
          <span>Sign Out</span>
        </button>
      </div>

      {liveAlert && (
        <div className="alert alert-pin" role="status">
          <Bell size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span style={{ flex: 1 }}>
            <strong>Live Notification:</strong> {liveAlert}
          </span>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => setLiveAlert(null)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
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

      {/* Daily & Monthly Traffic Monitor */}
      <TrafficMonitor
        stats={trafficStats}
        loading={loadingTraffic}
        pendingCount={pendingQueue.length}
        onRefresh={() => void loadTraffic()}
      />

      {/* Admin Composer (Publish Direct or Edit Any Admin/User Post) */}
      <form
        className={`card composer-card ${isDragging ? 'dragging' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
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
              {editingRow
                ? `Editing #${editingRow.id} (${
                    editingRow.is_admin_post ? 'Admin Post' : `by ${editingRow.author_name || 'Member'}`
                  })`
                : 'Publish Directly as Admin'}
            </strong>
            {editingRow && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setEditingRow(null);
                  setDraft(EMPTY_DRAFT);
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
              <span>Upload Text File</span>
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
            placeholder="Title (e.g., Starter Code, API Spec, Assignment Instructions)"
            value={draft.title}
            onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
            aria-label="Post title"
          />

          <select
            className="select"
            value={draft.format}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, format: e.target.value as MessageFormat }))
            }
            aria-label="Post format"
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
              placeholder="Write or paste code, data, or text — or drag & drop a file..."
              value={draft.content}
              onChange={(e) => setDraft((prev) => ({ ...prev, content: e.target.value }))}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              aria-label="Post content"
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
                  Preview renders here.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="composer-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={draft.is_pinned}
                onChange={(e) => setDraft((prev) => ({ ...prev, is_pinned: e.target.checked }))}
              />
              <span>Pin to Spotlight</span>
            </label>

            {pinnedMessage && pinnedMessage.id !== editingRow?.id && !draft.is_pinned && (
              <span className="muted" style={{ fontSize: 12 }}>
                Currently pinned: #{pinnedMessage.id}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              className="mono"
              style={{ fontSize: 12, color: overLimit ? 'var(--danger)' : 'var(--text-muted)' }}
            >
              {charCount.toLocaleString()} / {MAX_TEXT_LENGTH.toLocaleString()}
            </span>

            {editingRow && editingRow.status === 'pending' && (
              <button
                type="button"
                className="btn btn-success"
                disabled={submitting || !draft.content.trim() || overLimit}
                onClick={() => void handleSave({ andApprove: true })}
              >
                <CheckCircle2 size={14} />
                <span>Save &amp; Approve Live</span>
              </button>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !draft.content.trim() || overLimit}
            >
              <Send size={14} />
              <span>
                {submitting
                  ? 'Saving...'
                  : editingRow
                    ? 'Save Changes'
                    : 'Publish Live'}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* Pending User Requests Queue */}
      <section aria-label="Pending approval requests">
        <div className="section-header">
          <h2 className="section-title">
            <Clock size={16} style={{ color: 'var(--pin)' }} />
            <span>Pending User Requests</span>
            <span className="count-pill">{pendingQueue.length}</span>
          </h2>
        </div>

        {pendingQueue.length === 0 ? (
          <div className="card empty-state" style={{ padding: '24px 20px' }}>
            <div className="muted" style={{ fontSize: 14 }}>
              No pending requests. New submissions from registered users will appear here immediately.
            </div>
          </div>
        ) : (
          <div className="feed-list">
            {pendingQueue.map((row) => {
              const busy = busyRowId === row.id;
              const rejecting = rejectingId === row.id;
              const snippet = row.content.replace(/\s+/g, ' ').trim().slice(0, 180);

              return (
                <div
                  key={row.id}
                  className="card"
                  style={{ padding: '16px 18px', borderColor: 'var(--pin-border)' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 230 }}>
                      <div className="badge-row" style={{ marginBottom: 6 }}>
                        <span className="badge badge-pin">
                          <Clock size={11} /> Pending Review
                        </span>
                        <span className="badge">
                          <User size={11} /> {row.author_name || 'Member'}
                        </span>
                        <span className="badge">{row.format}</span>
                        {row.source_filename && (
                          <span className="badge badge-mono">{row.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(row.created_at)}>
                          {formatRelativeTime(row.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15.5 }}>
                        {row.title || <span className="muted">(Untitled request)</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 13, marginTop: 4, wordBreak: 'break-word' }}>
                        {snippet}
                        {row.content.length > 180 ? '…' : ''}
                      </div>
                    </div>

                    <div className="card-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setReaderItem(row)}
                      >
                        <Eye size={13} />
                        <span>Inspect</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => handleStartEdit(row)}
                      >
                        <Edit3 size={13} />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm btn-success"
                        disabled={busy}
                        onClick={() => void handleApprove(row, false)}
                      >
                        <CheckCircle2 size={13} />
                        <span>{busy ? 'Working...' : 'Approve'}</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => void handleApprove(row, true)}
                        title="Approve and pin to Spotlight"
                      >
                        <Pin size={13} />
                        <span>Approve &amp; Pin</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={busy}
                        onClick={() => {
                          setRejectingId(rejecting ? null : row.id);
                          setRejectNote('');
                        }}
                      >
                        <XCircle size={13} />
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>

                  {rejecting && (
                    <div
                      style={{
                        marginTop: 12,
                        paddingTop: 12,
                        borderTop: '1px solid var(--border)',
                        display: 'flex',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <input
                        type="text"
                        className="input"
                        style={{ flex: 1, minWidth: 220 }}
                        maxLength={500}
                        placeholder="Optional note for the contributor (e.g., reason for decline)..."
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={busy}
                        onClick={() => void handleReject(row)}
                      >
                        Confirm Decline
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setRejectingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* All Posts Manager (Admin + User posts — all editable!) */}
      <section aria-label="Manage all posts">
        <div className="section-header">
          <h2 className="section-title">
            <span>All Posts (Admin &amp; Contributors)</span>
            <span className="count-pill">{filteredMessages.length}</span>
          </h2>

          <div className="toolbar">
            <div className="search-box" style={{ minWidth: 220 }}>
              <Search size={14} className="search-icon" />
              <input
                type="search"
                className="input"
                placeholder="Search posts, files, authors..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>

            <div className="filter-tabs" role="tablist" aria-label="Filter by status">
              {(['all', 'approved', 'pending', 'rejected'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === st}
                  className={`filter-tab ${statusFilter === st ? 'active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loadingList ? (
          <div className="card empty-state">
            <div className="muted">Loading posts...</div>
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="card empty-state">
            <div className="muted">No posts match this filter.</div>
          </div>
        ) : (
          <div className="feed-list">
            {filteredMessages.map((msg) => {
              const busy = busyRowId === msg.id;
              const confirmingDelete = confirmDeleteId === msg.id;
              const snippet = msg.content.replace(/\s+/g, ' ').trim().slice(0, 140);

              return (
                <div key={msg.id} className="card" style={{ padding: '14px 18px' }}>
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
                        <span className="badge badge-mono">#{msg.id}</span>

                        {msg.status === 'approved' && (
                          <span className="badge badge-success">Approved</span>
                        )}
                        {msg.status === 'pending' && (
                          <span className="badge badge-pin">Pending</span>
                        )}
                        {msg.status === 'rejected' && (
                          <span className="badge badge-danger">Declined</span>
                        )}

                        {msg.is_admin_post ? (
                          <span className="badge badge-accent">
                            <ShieldCheck size={11} /> Admin
                          </span>
                        ) : (
                          <span className="badge">
                            <User size={11} /> {msg.author_name || 'Member'}
                          </span>
                        )}

                        {msg.is_pinned && (
                          <span className="badge badge-pin">
                            <Pin size={11} /> Pinned
                          </span>
                        )}

                        <span className="badge">{msg.format}</span>
                        {msg.source_filename && (
                          <span className="badge badge-mono">{msg.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(msg.created_at)}>
                          {formatRelativeTime(msg.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15 }}>
                        {msg.title || <span className="muted">(Untitled post)</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                        {snippet}
                        {msg.content.length > 140 ? '…' : ''}
                      </div>
                    </div>

                    <div className="card-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setReaderItem(msg)}
                      >
                        <Eye size={13} />
                      </button>

                      {msg.status === 'approved' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => void handleTogglePin(msg)}
                          title={msg.is_pinned ? 'Unpin from Spotlight' : 'Pin to Spotlight'}
                        >
                          {msg.is_pinned ? <PinOff size={13} /> : <Pin size={13} />}
                          <span>{msg.is_pinned ? 'Unpin' : 'Pin'}</span>
                        </button>
                      )}

                      {msg.status !== 'approved' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-success"
                          disabled={busy}
                          onClick={() => void handleApprove(msg, false)}
                        >
                          <CheckCircle2 size={13} />
                          <span>Approve</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => handleStartEdit(msg)}
                      >
                        <Edit3 size={13} />
                        <span>Edit</span>
                      </button>

                      {confirmingDelete ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busy}
                            onClick={() => void handleDelete(msg.id)}
                          >
                            <Trash2 size={13} />
                            <span>{busy ? 'Deleting...' : 'Confirm?'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(msg.id)}
                        >
                          <Trash2 size={13} />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {hasMore && (
          <div className="load-more-wrap">
            <button type="button" className="btn" disabled={loadingMore} onClick={() => void handleLoadMore()}>
              {loadingMore ? 'Loading...' : 'Load older posts'}
            </button>
          </div>
        )}
      </section>

      <ReaderModal message={readerItem} onClose={() => setReaderItem(null)} />
    </div>
  );
}
