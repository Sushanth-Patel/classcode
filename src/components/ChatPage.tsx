import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  Edit2,
  MessageCircle,
  SendHorizontal,
  ShieldAlert,
  SmilePlus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  formatChatDayLabel,
  formatClockTime,
  formatExactTime,
  getLocalDayKey,
} from '../lib/formatTime';
import {
  deleteChatMessage,
  fetchChatMessages,
  fetchChatReactions,
  getOrCreateVisitorKey,
  isSupabaseConfigured,
  sendChatMessage,
  supabase,
  toggleChatReaction,
} from '../lib/supabase';
import {
  CHAT_EMOJIS,
  type ChatEmoji,
  type ChatMessageRow,
  type ChatReactionRow,
} from '../types';
import { SetupNotice } from './SetupNotice';

interface ChatPageProps {
  isAdmin: boolean;
  onlineCount: number;
  nickname: string;
  onOpenNicknameModal: () => void;
  onBackHome: () => void;
}

const SENDER_COLORS = [
  '#0f766e',
  '#b45309',
  '#1d4ed8',
  '#9b1c6d',
  '#047857',
  '#6d28d9',
  '#c2410c',
  '#0369a1',
];

function getSenderColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
}

export function ChatPage({
  isAdmin,
  onlineCount,
  nickname,
  onOpenNicknameModal,
  onBackHome,
}: ChatPageProps) {
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [reactions, setReactions] = useState<ChatReactionRow[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPickerForId, setOpenPickerForId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const myVisitorKey = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return getOrCreateVisitorKey();
  }, []);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const initialScrollDoneRef = useRef(false);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const loadChat = useCallback(async (opts?: { silent?: boolean }) => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }
    if (!opts?.silent) setLoading(true);
    try {
      const msgs = await fetchChatMessages(100);
      setMessages(msgs);
      const reacts = await fetchChatReactions(msgs.map((m) => m.id));
      setReactions(reacts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChat();
  }, [loadChat]);

  useEffect(() => {
    if (!loading && !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      window.setTimeout(() => scrollToBottom('auto'), 20);
    }
  }, [loading, scrollToBottom]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    const channel = client
      .channel('classcode-whatsapp-chat')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const added = payload.new as ChatMessageRow;
            const el = scrollRef.current;
            const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
            setMessages((prev) => {
              if (prev.some((m) => m.id === added.id)) return prev;
              return [...prev, added].slice(-100);
            });
            if (nearBottom) {
              window.setTimeout(() => scrollToBottom('smooth'), 40);
            }
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as Partial<ChatMessageRow>;
            if (typeof removed.id === 'number') {
              setMessages((prev) => prev.filter((m) => m.id !== removed.id));
              setReactions((prev) => prev.filter((r) => r.message_id !== removed.id));
            } else {
              void loadChat({ silent: true });
            }
          }
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_reactions' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const added = payload.new as ChatReactionRow;
            setReactions((prev) => {
              if (prev.some((r) => r.id === added.id)) return prev;
              return [...prev, added];
            });
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as Partial<ChatReactionRow>;
            if (typeof removed.id === 'number') {
              setReactions((prev) => prev.filter((r) => r.id !== removed.id));
            } else {
              void loadChat({ silent: true });
            }
          }
        },
      )
      .subscribe();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadChat({ silent: true });
      }
    }, 20_000);

    return () => {
      window.clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [loadChat, scrollToBottom]);

  useEffect(() => {
    if (confirmDeleteId === null) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  useEffect(() => {
    if (openPickerForId === null) return;
    const closePicker = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.wa-reaction-anchor')) return;
      setOpenPickerForId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPickerForId(null);
    };
    window.addEventListener('click', closePicker);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closePicker);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openPickerForId]);

  const reactionsByMessage = useMemo(() => {
    const map = new Map<number, Map<ChatEmoji, { count: number; mine: boolean }>>();
    for (const r of reactions) {
      let msgMap = map.get(r.message_id);
      if (!msgMap) {
        msgMap = new Map();
        map.set(r.message_id, msgMap);
      }
      const prev = msgMap.get(r.emoji) ?? { count: 0, mine: false };
      msgMap.set(r.emoji, {
        count: prev.count + 1,
        mine: prev.mine || r.visitor_key === myVisitorKey,
      });
    }
    return map;
  }, [reactions, myVisitorKey]);

  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  };

  const submitMessage = async () => {
    setError(null);
    if (!nickname.trim()) {
      onOpenNicknameModal();
      return;
    }
    if (!body.trim() || sending) return;

    setSending(true);
    try {
      const inserted = await sendChatMessage(nickname, body);
      setBody('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      setMessages((prev) => (prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]));
      window.setTimeout(() => scrollToBottom('smooth'), 30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (messageId: number, emoji: ChatEmoji) => {
    setError(null);
    const current = reactionsByMessage.get(messageId)?.get(emoji)?.mine ?? false;
    setOpenPickerForId(null);

    if (current) {
      setReactions((prev) =>
        prev.filter(
          (r) => !(r.message_id === messageId && r.emoji === emoji && r.visitor_key === myVisitorKey),
        ),
      );
    } else {
      const optimistic: ChatReactionRow = {
        id: -Date.now(),
        message_id: messageId,
        emoji,
        visitor_key: myVisitorKey,
        created_at: new Date().toISOString(),
      };
      setReactions((prev) => [...prev, optimistic]);
    }

    try {
      await toggleChatReaction(messageId, emoji, current);
      await loadChat({ silent: true });
    } catch (err) {
      await loadChat({ silent: true });
      setError(err instanceof Error ? err.message : 'Could not update reaction.');
    }
  };

  const handleDeleteChat = async (id: number) => {
    try {
      await deleteChatMessage(id);
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete chat message.');
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <main className="main-content">
        <SetupNotice />
      </main>
    );
  }

  const subtitleParts: string[] = [];
  if (onlineCount > 0) {
    subtitleParts.push(`${onlineCount} active`);
  }
  subtitleParts.push(`${messages.length} ${messages.length === 1 ? 'message' : 'messages'}`);

  return (
    <div className="wa-page">
      <div className="wa-shell" aria-label="Class Chat window">
        <header className="wa-header">
          <div className="wa-header-left">
            <a
              href="/"
              className="wa-back-btn"
              onClick={(e) => {
                e.preventDefault();
                onBackHome();
              }}
              aria-label="Back to Home"
              title="Back to Home"
            >
              <ArrowLeft size={19} />
              <span className="wa-back-label">Home</span>
            </a>

            <div className="wa-avatar" aria-hidden="true">
              <MessageCircle size={19} />
            </div>

            <div className="wa-title-stack">
              <h1 className="wa-title">Class Chat</h1>
              <div className="wa-subtitle">{subtitleParts.join(' · ')}</div>
            </div>
          </div>

          <button
            type="button"
            className="wa-nick-btn"
            onClick={onOpenNicknameModal}
            title="Change your name or nickname"
          >
            <User size={13} />
            <span className="wa-nick-text">{nickname || 'Set name'}</span>
            <Edit2 size={11} />
          </button>
        </header>

        <div
          ref={scrollRef}
          className="wa-canvas"
          onScroll={(e) => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            setShowScrollBottom(distanceFromBottom > 140);
          }}
        >
          <div className="wa-system-pill">
            <ShieldAlert size={13} style={{ flexShrink: 0 }} />
            <span>Open class room. Abusive words are strictly blocked.</span>
          </div>

          {loading ? (
            <div className="wa-empty-note">Loading messages...</div>
          ) : messages.length === 0 ? (
            <div className="wa-empty-note">
              No messages yet — say hello to start the chat!
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const dayKey = getLocalDayKey(msg.created_at);
              const prevDayKey = prevMsg ? getLocalDayKey(prevMsg.created_at) : '';
              const showDayDivider = dayKey !== prevDayKey;

              const isMine = msg.visitor_key === myVisitorKey;
              const isGroupedWithPrev =
                Boolean(prevMsg) &&
                !showDayDivider &&
                prevMsg!.visitor_key === msg.visitor_key &&
                prevMsg!.nickname === msg.nickname;

              const msgReactions = reactionsByMessage.get(msg.id);
              const hasReactions =
                msgReactions !== undefined &&
                Array.from(msgReactions.values()).some((info) => info.count > 0);

              return (
                <div key={msg.id}>
                  {showDayDivider && (
                    <div className="wa-date-divider">
                      <span>{formatChatDayLabel(msg.created_at)}</span>
                    </div>
                  )}

                  <div
                    className={`wa-row ${isMine ? 'mine' : 'theirs'} ${
                      isGroupedWithPrev ? 'grouped' : 'first-in-group'
                    }`}
                  >
                    <div className="wa-msg-cluster wa-reaction-anchor">
                      <div
                        className={`wa-bubble ${isMine ? 'mine' : 'theirs'} ${
                          isGroupedWithPrev ? '' : 'has-tail'
                        }`}
                      >
                        {!isMine && !isGroupedWithPrev && (
                          <div
                            className="wa-sender-name"
                            style={{ color: getSenderColor(msg.nickname) }}
                          >
                            {msg.nickname}
                          </div>
                        )}

                        <div className="wa-bubble-content">
                          <span className="wa-text">{msg.body}</span>
                          <span
                            className="wa-meta"
                            title={formatExactTime(msg.created_at)}
                          >
                            <span>{formatClockTime(msg.created_at)}</span>
                            {isMine && (
                              <CheckCheck
                                size={14}
                                className="wa-ticks"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        </div>

                        {hasReactions && (
                          <div className="wa-reactions">
                            {CHAT_EMOJIS.map((emoji) => {
                              const info = msgReactions?.get(emoji);
                              if (!info || info.count === 0) return null;
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  className={`wa-reaction-pill ${info.mine ? 'active' : ''}`}
                                  onClick={() => void handleToggleReaction(msg.id, emoji)}
                                >
                                  <span>{emoji}</span>
                                  <span>{info.count}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {openPickerForId === msg.id && (
                        <div className="wa-reaction-picker" role="menu">
                          {CHAT_EMOJIS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              className="reaction-pick-item"
                              onClick={() => void handleToggleReaction(msg.id, emoji)}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="wa-msg-actions">
                        <button
                          type="button"
                          className="wa-act-btn"
                          onClick={() =>
                            setOpenPickerForId((prev) => (prev === msg.id ? null : msg.id))
                          }
                          aria-label="React to message"
                          title="React"
                        >
                          <SmilePlus size={15} />
                        </button>

                        {isAdmin &&
                          (confirmDeleteId === msg.id ? (
                            <div className="wa-delete-confirm">
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                onClick={() => void handleDeleteChat(msg.id)}
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="wa-act-btn danger"
                              onClick={() => setConfirmDeleteId(msg.id)}
                              aria-label="Delete chat message"
                              title="Delete message (Admin)"
                            >
                              <Trash2 size={14} />
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {showScrollBottom && (
          <button
            type="button"
            className="wa-scroll-fab"
            onClick={() => scrollToBottom('smooth')}
            aria-label="Scroll to latest message"
            title="Scroll to bottom"
          >
            <ChevronDown size={19} />
          </button>
        )}

        <footer className="wa-footer">
          {error && (
            <div className="wa-error-bar" role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
              <button
                type="button"
                className="btn btn-icon-sm btn-ghost"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {!nickname.trim() ? (
            <div className="wa-need-name">
              <button
                type="button"
                className="btn btn-primary"
                onClick={onOpenNicknameModal}
              >
                <User size={14} />
                <span>Enter Name or Nickname to Chat</span>
              </button>
            </div>
          ) : (
            <form
              className="wa-compose-row"
              onSubmit={(e) => {
                e.preventDefault();
                void submitMessage();
              }}
            >
              <div className="wa-input-pill">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  className="wa-textarea"
                  maxLength={1000}
                  placeholder={`Message as ${nickname}...`}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    resizeTextarea(e.currentTarget);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void submitMessage();
                    }
                  }}
                  aria-label="Type a message"
                />
              </div>

              <button
                type="submit"
                className="wa-send-btn"
                disabled={sending || !body.trim()}
                aria-label="Send message"
                title="Send"
              >
                <SendHorizontal size={18} />
              </button>
            </form>
          )}
        </footer>
      </div>
    </div>
  );
}
