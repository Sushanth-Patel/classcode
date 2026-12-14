import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, MessageCircle, ShieldAlert, User, X } from 'lucide-react';
import { containsAbusiveLanguage } from '../lib/profanityFilter';

export const CHAT_NICKNAME_STORAGE_KEY = 'classcode_chat_nickname';

interface JoinChatModalProps {
  open: boolean;
  initialNickname?: string;
  isSwitchingNickname?: boolean;
  onClose: () => void;
  onConfirm: (nickname: string) => void;
}

export function JoinChatModal({
  open,
  initialNickname = '',
  isSwitchingNickname = false,
  onClose,
  onConfirm,
}: JoinChatModalProps) {
  const [draft, setDraft] = useState(initialNickname);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(initialNickname);
    setError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, initialNickname]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = draft.trim();
    if (trimmed.length < 2 || trimmed.length > 32) {
      setError('Please enter a name or nickname between 2 and 32 characters.');
      return;
    }
    if (containsAbusiveLanguage(trimmed)) {
      setError('Abusive or inappropriate words are not allowed in names or nicknames.');
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-chat-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel join-chat-modal">
        <div className="card-header" style={{ alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="join-modal-icon" aria-hidden="true">
              <MessageCircle size={18} />
            </span>
            <div>
              <h2 id="join-chat-modal-title" className="message-title" style={{ fontSize: 17 }}>
                {isSwitchingNickname ? 'Change Name or Nickname' : 'Join Class Chat'}
              </h2>
              <div className="muted" style={{ fontSize: 12.5 }}>
                Enter your name or nickname to open the chat room
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && (
            <div className="alert alert-error" role="alert" style={{ padding: '10px 12px', fontSize: 13 }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="join-chat-nickname-input">Name or Nickname</label>
            <div className="join-input-wrap">
              <User size={15} className="join-input-icon" aria-hidden="true" />
              <input
                ref={inputRef}
                id="join-chat-nickname-input"
                type="text"
                className="input join-input"
                minLength={2}
                maxLength={32}
                required
                placeholder="Enter name or nickname..."
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                autoComplete="nickname"
              />
            </div>
          </div>

          <div className="chat-rule-note">
            <ShieldAlert size={14} style={{ flexShrink: 0 }} />
            <span>Respectful space — abusive words are strictly blocked.</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              <span>{isSwitchingNickname ? 'Save Name' : 'Enter Chat'}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
