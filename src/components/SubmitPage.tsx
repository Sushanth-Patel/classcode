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
  Image as ImageIcon,
  ImagePlus,
  Send,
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
  fetchMySubmissions,
  submitUserRequest,
  supabase,
  updatePendingSubmission,
  uploadPostImage,
} from '../lib/supabase';
import type { MessageDraft, MessageFormat, MessageRow } from '../types';
import { MessageBody } from './MessageBody';
import { ReaderModal } from './ReaderModal';

interface SubmitPageProps {
  session: Session;
  isAdmin: boolean;
  onNavigateHome: () => void;
  onNavigateAdmin: () => void;
}

type EditorMode = 'write' | 'preview' | 'split';

const EMPTY_SUBMISSION: Omit<MessageDraft, 'is_pinned'> = {
  title: '',
  content: '',
  format: 'code',
  source_filename: null,
  image_url: null,
  image_path: null,
};

export function SubmitPage({
  session,
  isAdmin,
  onNavigateHome,
  onNavigateAdmin,
}: SubmitPageProps) {
  const [draft, setDraft] = useState<Omit<MessageDraft, 'is_pinned'>>(EMPTY_SUBMISSION);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [submissions, setSubmissions] = useState<MessageRow[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [readerItem, setReaderItem] = useState<MessageRow | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const loadMine = useCallback(async (userId: string) => {
    setLoadingMine(true);
    try {
      const rows = await fetchMySubmissions(userId);
      setSubmissions(rows);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load your submissions.');
    } finally {
      setLoadingMine(false);
    }
  }, []);

  useEffect(() => {
    void loadMine(session.user.id);
  }, [loadMine, session.user.id]);

  useEffect(() => {
    if (!supabase) return;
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

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMine(userId);
      }
    }, 20_000);

    return () => {
      window.clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [session.user.id, loadMine]);

  useEffect(() => {
    if (!actionSuccess) return;
    const timer = window.setTimeout(() => setActionSuccess(null), 6000);
    return () => window.clearTimeout(timer);
  }, [actionSuccess]);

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

  const handleSubmitRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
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

    const userDisplayName =
      (session.user.user_metadata?.display_name as string | undefined) ||
      session.user.email?.split('@')[0] ||
      'Member';

    try {
      let nextDraft = { ...draft };
      if (pendingImageFile) {
        const uploaded = await uploadPostImage(pendingImageFile, session.user.id);
        nextDraft.image_url = uploaded.imageUrl;
        nextDraft.image_path = uploaded.imagePath;
      }

      if (editingId !== null) {
        await updatePendingSubmission(editingId, nextDraft);
        setActionSuccess(`Updated pending submission #${editingId}.`);
        setEditingId(null);
      } else {
        await submitUserRequest(nextDraft, session.user.id, userDisplayName);
        setActionSuccess(
          'Submitted! The admin has been notified and your post will go live on Home once approved.',
        );
      }
      setDraft(EMPTY_SUBMISSION);
      clearImage();
      await loadMine(session.user.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  const charCount = draft.content.length;
  const overLimit = charCount > MAX_TEXT_LENGTH;
  const userLabel =
    (session.user.user_metadata?.display_name as string | undefined) ||
    session.user.email ||
    'Member';

  const activePreviewImage = imagePreviewUrl || draft.image_url;

  return (
    <div className="admin-grid">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Share Code, Text &amp; Pictures</h1>
          <div className="muted" style={{ fontSize: 13 }}>
            Signed in as <strong>{userLabel}</strong> · Submissions notify the admin and go live on Home after
            approval
          </div>
        </div>
      </div>

      {isAdmin && (
        <div className="alert alert-accent">
          <Check size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1 }}>
            You are signed in as the <strong>Admin</strong>. Open{' '}
            <a
              href="/admin/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateAdmin();
              }}
              style={{ fontWeight: 600 }}
            >
              Admin Dashboard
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
              {editingId !== null ? `Editing Pending Request #${editingId}` : 'Request Live Share'}
            </strong>
            {editingId !== null && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setEditingId(null);
                  setDraft(EMPTY_SUBMISSION);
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
            placeholder="Optional title (e.g., Screenshot, Code Snippet, Notes)"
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
                  : 'Included with submission'}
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
              placeholder="Paste code/text, or drop/paste an image screenshot (Ctrl+V)..."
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
                  Live preview appears here.
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="composer-footer">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Your post will be reviewed by the admin before appearing on Home.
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
              disabled={submitting || !hasContentOrImage || overLimit}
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
              You haven&apos;t submitted any code, text, or pictures yet.
            </div>
          </div>
        ) : (
          <div className="feed-list">
            {submissions.map((item) => {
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

                        {item.content.trim() && <span className="badge">{item.format}</span>}
                        {item.image_url && (
                          <span className="badge">
                            <ImageIcon size={11} /> Pic
                          </span>
                        )}
                        {item.source_filename && (
                          <span className="badge badge-mono">{item.source_filename}</span>
                        )}
                        <span className="timestamp" title={formatExactTime(item.created_at)}>
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>

                      <div style={{ fontWeight: 600, fontSize: 15 }}>
                        {item.title || (item.image_url ? 'Picture Submission' : <span className="muted">(Untitled submission)</span>)}
                      </div>
                      {snippet && (
                        <div className="muted" style={{ fontSize: 13, marginTop: 3, wordBreak: 'break-word' }}>
                          {snippet}
                          {item.content.length > 140 ? '…' : ''}
                        </div>
                      )}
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
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setEditingId(item.id);
                            setPendingImageFile(null);
                            setImagePreviewUrl(item.image_url);
                            setDraft({
                              title: item.title ?? '',
                              content: item.content,
                              format: item.format,
                              source_filename: item.source_filename,
                              image_url: item.image_url,
                              image_path: item.image_path,
                            });
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          <Edit3 size={13} />
                          <span>Edit</span>
                        </button>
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
