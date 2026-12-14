import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileUp,
  Image as ImageIcon,
  ImagePlus,
  KeyRound,
  MessageSquare,
  Pin,
  PinOff,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  ACCEPTED_IMAGE_MIME_TYPES,
  ACCEPTED_TEXT_EXTENSIONS,
  isImageFile,
  MAX_TEXT_LENGTH,
  readTextFileSafely,
  validateImageFile,
} from '../lib/fileUtils';
import { formatExactTime, formatRelativeTime } from '../lib/formatTime';
import {
  changeAdminPassword,
  deleteChatMessage,
  deleteMessage,
  fetchAdminMessagesPage,
  fetchChatMessages,
  fetchPendingSubmissions,
  fetchTrafficStats,
  publishAdminMessage,
  reviewSubmission,
  supabase,
  toggleMessagePin,
  updateMessage,
  uploadPostImage,
} from '../lib/supabase';
import type {
  ChatMessageRow,
  MessageDraft,
  MessageFormat,
  MessageRow,
  MessageStatus,
  TrafficStats,
} from '../types';
import { MessageBody } from './MessageBody';
import { PasswordInput } from './PasswordInput';
import { ReaderModal } from './ReaderModal';
import { TrafficMonitor } from './TrafficMonitor';

interface AdminPageProps {
  session: Session;
  pinnedMessage: MessageRow | null;
  onlineCount: number;
  onRefreshPublicFeed: () => Promise<void>;
}

type EditorMode = 'write' | 'preview' | 'split';
type StatusFilter = 'all' | MessageStatus;

const EMPTY_DRAFT: MessageDraft = {
  title: '',
  content: '',
  format: 'code',
  source_filename: null,
  image_url: null,
  image_path: null,
  is_pinned: false,
};

export function AdminPage({
  session,
  pinnedMessage,
  onlineCount,
  onRefreshPublicFeed,
}: AdminPageProps) {
  const [allMessages, setAllMessages] = useState<MessageRow[]>([]);
  const [pendingQueue, setPendingQueue] = useState<MessageRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [trafficStats, setTrafficStats] = useState<TrafficStats | null>(null);
  const [loadingTraffic, setLoadingTraffic] = useState(false);

  const [draft, setDraft] = useState<MessageDraft>(EMPTY_DRAFT);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [editingRow, setEditingRow] = useState<MessageRow | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);

  // Change Password form
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [busyRowId, setBusyRowId] = useState<number | null>(null);
  const [readerItem, setReaderItem] = useState<MessageRow | null>(null);
  const [chatModList, setChatModList] = useState<ChatMessageRow[]>([]);
  const [confirmChatDeleteId, setConfirmChatDeleteId] = useState<number | null>(null);
  const [busyChatId, setBusyChatId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const initialAdminLoadRef = useRef(false);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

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
      const [pending, page, chats] = await Promise.all([
        fetchPendingSubmissions(),
        fetchAdminMessagesPage(undefined, 40),
        fetchChatMessages(60),
      ]);
      setPendingQueue(pending);
      setAllMessages(page.items);
      setHasMore(page.hasMore);
      setChatModList(chats.slice().reverse());
      initialAdminLoadRef.current = true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load admin posts.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadAdminMessages(), loadTraffic()]);
  }, [loadAdminMessages, loadTraffic]);

  useEffect(() => {
    if (!supabase) return;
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
                  row.title || row.source_filename || (row.image_url ? 'Picture' : row.content.slice(0, 48))
                }"`,
              );
            }
          }
          void loadAdminMessages();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages' },
        () => {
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

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void Promise.all([loadAdminMessages(), loadTraffic()]);
      }
    }, 15_000);

    return () => {
      window.clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [loadAdminMessages, loadTraffic]);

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

  const clearImage = () => {
    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setPendingImageFile(null);
    setImagePreviewUrl(null);
    setDraft((prev) => ({ ...prev, image_url: null, image_path: null }));
  };

  const handleImageSelected = (file: File) => {
    setActionError(null);
    try {
      validateImageFile(file);
      if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
      setPendingImageFile(file);
      setImagePreviewUrl(URL.createObjectURL(file));
      setActionSuccess(`Attached picture "${file.name}".`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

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

  const handleFileSelected = async (file: File) => {
    if (isImageFile(file)) {
      handleImageSelected(file);
      return;
    }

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

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        handleImageSelected(file);
      }
    }
  };

  const hasContentOrImage =
    draft.content.trim().length > 0 || Boolean(pendingImageFile) || Boolean(draft.image_url);

  const handleSave = async (opts?: { andApprove?: boolean }) => {
    if (!hasContentOrImage) {
      setActionError('Please enter text/code or attach a picture.');
      return;
    }
    if (draft.content.length > MAX_TEXT_LENGTH) {
      setActionError(`Content exceeds ${MAX_TEXT_LENGTH.toLocaleString()} characters.`);
      return;
    }

    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    const adminName =
      (session.user.user_metadata?.display_name as string | undefined) || 'Sushanth Patel';

    try {
      let nextDraft = { ...draft };
      if (pendingImageFile) {
        const uploaded = await uploadPostImage(pendingImageFile, session.user.id);
        nextDraft.image_url = uploaded.imageUrl;
        nextDraft.image_path = uploaded.imagePath;
      }

      if (editingRow) {
        await updateMessage(editingRow.id, nextDraft);
        if (opts?.andApprove) {
          await reviewSubmission(editingRow.id, 'approved', session.user.id, {
            isPinned: nextDraft.is_pinned,
          });
          setActionSuccess(`Edited & approved post #${editingRow.id} live on Home.`);
        } else {
          setActionSuccess(`Updated post #${editingRow.id}.`);
        }
        setEditingRow(null);
      } else {
        await publishAdminMessage(nextDraft, session.user.id, adminName);
        setActionSuccess('Published live! Visitors see this immediately without redeploying.');
      }

      setDraft(EMPTY_DRAFT);
      clearImage();
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save post.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (row: MessageRow) => {
    setEditingRow(row);
    setPendingImageFile(null);
    setImagePreviewUrl(row.image_url);
    setDraft({
      title: row.title ?? '',
      content: row.content,
      format: row.format,
      source_filename: row.source_filename,
      image_url: row.image_url,
      image_path: row.image_path,
      is_pinned: row.is_pinned,
    });
    setActionError(null);
    setActionSuccess(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApprove = async (row: MessageRow, pinToSpotlight = false) => {
    setBusyRowId(row.id);
    setActionError(null);
    try {
      await reviewSubmission(row.id, 'approved', session.user.id, {
        isPinned: pinToSpotlight,
      });
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(
        `Approved "${row.title || row.source_filename || (row.image_url ? 'Picture' : `#${row.id}`)}" - now live on Home!`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to approve submission.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleReject = async (row: MessageRow) => {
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

  const handleDelete = async (row: MessageRow) => {
    setBusyRowId(row.id);
    setActionError(null);
    try {
      await deleteMessage(row.id, row.image_path);
      if (editingRow?.id === row.id) {
        setEditingRow(null);
        setDraft(EMPTY_DRAFT);
        clearImage();
      }
      setConfirmDeleteId(null);
      await Promise.all([loadAdminMessages(), onRefreshPublicFeed()]);
      setActionSuccess(`Deleted post #${row.id}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete post.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeleteChat = async (id: number) => {
    setBusyChatId(id);
    setActionError(null);
    try {
      await deleteChatMessage(id);
      setChatModList((prev) => prev.filter((c) => c.id !== id));
      setConfirmChatDeleteId(null);
      setActionSuccess(`Deleted chat message #${id}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete chat message.');
    } finally {
      setBusyChatId(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 4) {
      setPasswordError('New password must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      await changeAdminPassword(oldPassword, newPassword);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Admin password updated! Use your new password next time you log in.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setChangingPassword(false);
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

  const charCount = draft.content.length;
  const overLimit = charCount > MAX_TEXT_LENGTH;
  const adminDisplay =
    (session.user.user_metadata?.display_name as string | undefined) || 'Sushanth Patel';
  const activePreviewImage = imagePreviewUrl || draft.image_url;

  return (
    <div className="admin-grid">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={20} style={{ color: 'var(--accent)' }} />
            <span>ShareClassCode Admin Dashboard</span>
          </h1>
          <div className="muted" style={{ fontSize: 13 }}>
            Signed in as <strong>{adminDisplay}</strong> · Publish code, text &amp; pics live, approve requests, and
            monitor real-time traffic
          </div>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            setShowPasswordForm((prev) => !prev);
            setPasswordError(null);
            setPasswordSuccess(null);
          }}
        >
          <KeyRound size={13} />
          <span>{showPasswordForm ? 'Close Password Settings' : 'Change Password'}</span>
        </button>
      </div>

      {showPasswordForm && (
        <section className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <strong style={{ fontSize: 15 }}>Change Admin Password</strong>
            <div className="muted" style={{ fontSize: 12.5 }}>
              Enter your current (old) password and your new password to update your admin credentials.
            </div>
          </div>

          {passwordError && (
            <div className="alert alert-error" role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordSuccess && (
            <div className="alert alert-accent" role="status">
              <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleChangePassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="password-change-grid">
              <div className="field">
                <label htmlFor="old-pass">Old Password</label>
                <PasswordInput
                  id="old-pass"
                  value={oldPassword}
                  onChange={setOldPassword}
                  autoComplete="current-password"
                  placeholder="Enter old password"
                />
              </div>

              <div className="field">
                <label htmlFor="new-pass">New Password</label>
                <PasswordInput
                  id="new-pass"
                  value={newPassword}
                  onChange={setNewPassword}
                  minLength={4}
                  autoComplete="new-password"
                  placeholder="Enter new password"
                />
              </div>

              <div className="field">
                <label htmlFor="confirm-pass">Confirm New Password</label>
                <PasswordInput
                  id="confirm-pass"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  minLength={4}
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="submit" className="btn btn-primary" disabled={changingPassword}>
                <KeyRound size={14} />
                <span>{changingPassword ? 'Updating...' : 'Update Password'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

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

      <TrafficMonitor
        stats={trafficStats}
        loading={loadingTraffic}
        pendingCount={pendingQueue.length}
        onlineCount={onlineCount}
        onRefresh={() => void loadTraffic()}
      />

      <form
        className={`card composer-card ${isDragging ? 'dragging' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
        onPaste={handlePaste}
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
            <span>Drop an image, text, or code file here</span>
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
                  clearImage();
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
              ref={imageInputRef}
              type="file"
              accept={ACCEPTED_IMAGE_MIME_TYPES.join(',')}
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageSelected(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => imageInputRef.current?.click()}
            >
              <ImagePlus size={13} />
              <span>Attach Pic</span>
            </button>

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
            placeholder="Title (e.g., Starter Code, Diagram, Assignment Pic)"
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

        {activePreviewImage && (
          <div className="image-preview-bar">
            <img src={activePreviewImage} alt="Attached preview" className="image-preview-thumb" />
            <div style={{ flex: 1, minWidth: 140 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {pendingImageFile ? pendingImageFile.name : 'Attached picture'}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {pendingImageFile
                  ? `${Math.round(pendingImageFile.size / 1024)} KB · ready to upload`
                  : 'Included in post'}
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={clearImage}>
              <X size={13} />
              <span>Remove Pic</span>
            </button>
          </div>
        )}

        <div className={editorMode === 'split' ? 'composer-split' : undefined}>
          {editorMode !== 'preview' && (
            <textarea
              className="textarea"
              placeholder="Write or paste code/text, or drop/paste an image screenshot (Ctrl+V)..."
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
              {activePreviewImage && (
                <div className="post-image-frame">
                  <img src={activePreviewImage} alt="Preview" className="post-image-img" />
                </div>
              )}
              {draft.content.trim() ? (
                <MessageBody
                  content={draft.content}
                  format={draft.format}
                  sourceFilename={draft.source_filename}
                />
              ) : !activePreviewImage ? (
                <div className="muted" style={{ fontSize: 13 }}>
                  Preview renders here.
                </div>
              ) : null}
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
                disabled={submitting || !hasContentOrImage || overLimit}
                onClick={() => void handleSave({ andApprove: true })}
              >
                <CheckCircle2 size={14} />
                <span>Save &amp; Approve Live</span>
              </button>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !hasContentOrImage || overLimit}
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
              No pending requests. New submissions from registered users will appear here automatically.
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
                  style={{ padding: '16px 18px', outlineColor: 'var(--pin-border)' }}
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
                        {row.content.trim() && <span className="badge">{row.format}</span>}
                        {row.image_url && (
                          <span className="badge">
                            <ImageIcon size={11} /> Pic
                          </span>
                        )}
                        {row.source_filename && (
                          <span className="badge badge-mono">{row.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(row.created_at)}>
                          {formatRelativeTime(row.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15.5 }}>
                        {row.title || (row.image_url ? 'Picture Submission' : <span className="muted">(Untitled request)</span>)}
                      </div>
                      {snippet && (
                        <div className="muted" style={{ fontSize: 13, marginTop: 4, wordBreak: 'break-word' }}>
                          {snippet}
                          {row.content.length > 180 ? '...' : ''}
                        </div>
                      )}
                      {row.image_url && (
                        <div style={{ marginTop: 8 }}>
                          <img
                            src={row.image_url}
                            alt={row.title || 'Pending picture'}
                            className="image-preview-thumb"
                            style={{ width: 96, height: 68 }}
                          />
                        </div>
                      )}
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

                      {confirmDeleteId === row.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busy}
                            onClick={() => void handleDelete(row)}
                          >
                            <Trash2 size={13} />
                            <span>Confirm Delete</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-icon-sm btn-ghost"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(row.id)}
                          aria-label="Delete user submission"
                          title="Delete submission"
                          style={{ color: 'var(--danger)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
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
                        placeholder="Optional note for the contributor..."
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
                            <ShieldCheck size={11} /> {msg.author_name || 'Sushanth Patel'}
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

                        {msg.content.trim() && <span className="badge">{msg.format}</span>}
                        {msg.image_url && (
                          <span className="badge">
                            <ImageIcon size={11} /> Pic
                          </span>
                        )}
                        {msg.source_filename && (
                          <span className="badge badge-mono">{msg.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(msg.created_at)}>
                          {formatRelativeTime(msg.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15 }}>
                        {msg.title || (msg.image_url ? 'Picture Post' : <span className="muted">(Untitled post)</span>)}
                      </div>
                      {snippet && (
                        <div className="muted" style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                          {snippet}
                          {msg.content.length > 140 ? '...' : ''}
                        </div>
                      )}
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
                    </div>
                  </div>

                  <div className="card-footer-delete">
                    {confirmingDelete ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={busy}
                          onClick={() => void handleDelete(msg)}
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
                        className="btn btn-icon-sm btn-ghost"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(msg.id)}
                        aria-label="Delete post"
                        title="Delete post"
                        style={{ color: 'var(--danger)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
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

      <section aria-label="Manage class chat messages">
        <div className="section-header">
          <h2 className="section-title">
            <MessageSquare size={16} style={{ color: 'var(--accent)' }} />
            <span>Class Chat Moderation</span>
            <span className="count-pill">{chatModList.length}</span>
          </h2>
        </div>

        {chatModList.length === 0 ? (
          <div className="card empty-state" style={{ padding: '24px 18px' }}>
            <div className="muted">No chat messages yet.</div>
          </div>
        ) : (
          <div className="feed-list">
            {chatModList.map((chat) => {
              const deletingChat = busyChatId === chat.id;
              const confirming = confirmChatDeleteId === chat.id;
              return (
                <div
                  key={chat.id}
                  className="card"
                  style={{
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div className="badge-row" style={{ marginBottom: 4 }}>
                      <span className="badge badge-accent">@{chat.nickname}</span>
                      <span className="timestamp">{formatExactTime(chat.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 14, wordBreak: 'break-word' }}>{chat.body}</div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={deletingChat}
                          onClick={() => void handleDeleteChat(chat.id)}
                        >
                          <Trash2 size={13} />
                          <span>{deletingChat ? 'Deleting...' : 'Confirm?'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={deletingChat}
                          onClick={() => setConfirmChatDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-icon-sm btn-ghost"
                        disabled={deletingChat}
                        onClick={() => setConfirmChatDeleteId(chat.id)}
                        aria-label="Delete chat message"
                        title="Delete chat message"
                        style={{ color: 'var(--danger)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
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
