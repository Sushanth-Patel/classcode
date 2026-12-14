import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Edit2,
  MessageSquare,
  Send,
  ShieldAlert,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import { formatExactTime } from '../lib/formatTime';
import { containsAbusiveLanguage } from '../lib/profanityFilter';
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

interface ChatSectionProps {
  isAdmin: boolean;
}

const NICKNAME_STORAGE_KEY = 'classcode_chat_nickname';

export function ChatSection({ isAdmin }: ChatSectionProps) {
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [reactions, setReactions] = useState<ChatReactionRow[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const [nickname, setNickname] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(NICKNAME_STORAGE_KEY) ?? '';
  });
  const [nicknameDraft, setNicknameDraft] = useState<string>(nickname);
  const [editingNickname, setEditingNickname] = useState<boolean>(!nickname.trim());

  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPickerForId, setOpenPickerForId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const myVisitorKey = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return getOrCreateVisitorKey();
  }, []);

  const listRef = useRef<HTMLDivElement | null>(null);

  const loadChat = useCallback(async (opts?: { silent?: boolean }) => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }
    if (!opts?.silent) setLoading(true);
    try {
      const msgs = await fetchChatMessages(60);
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
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    const channel = client
      .channel('classcode-anonymous-chat')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const added = payload.new as ChatMessageRow;
            setMessages((prev) => {
              if (prev.some((m) => m.id === added.id)) return prev;
              return [...prev, added].slice(-60);
            });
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
  }, [loadChat]);

  useEffect(() => {
    if (confirmDeleteId === null) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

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

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = nicknameDraft.trim();
    if (trimmed.length < 2 || trimmed.length > 32) {
      setError('Nickname must be between 2 and 32 characters.');
      return;
    }
    if (containsAbusiveLanguage(trimmed)) {
      setError('Abusive or inappropriate words are not allowed in nicknames.');
      return;
    }
    setNickname(trimmed);
    window.localStorage.setItem(NICKNAME_STORAGE_KEY, trimmed);
    setEditingNickname(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!nickname.trim()) {
      setEditingNickname(true);
      setError('Please enter a nickname before sending a chat message.');
      return;
    }
    if (!body.trim()) return;

    setSending(true);
    try {
      const inserted = await sendChatMessage(nickname, body);
      setBody('');
      setMessages((prev) => (prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]));
      window.setTimeout(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      }, 40);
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

    // Optimistic local state update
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

  if (!isSupabaseConfigured) return null;

  return (
    <section className="card chat-card" aria-label="Anonymous live chat">
      <div className="card-header" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <MessageSquare size={17} style={{ color: 'var(--accent)' }} />
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Class Chat</h2>
          <span className="badge">Open to all · Reactions</span>
        </div>

        {!editingNickname && nickname && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="badge badge-accent">{nickname}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setNicknameDraft(nickname);
                setEditingNickname(true);
              }}
              title="Change nickname"
            >
              <Edit2 size={12} />
              <span>Nickname</span>
            </button>
          </div>
        )}
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="chat-rule-note">
          <ShieldAlert size={14} style={{ flexShrink: 0 }} />
          <span>Enter a nickname to chat freely. Abusive words are strictly blocked.</span>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ padding: '9px 12px', fontSize: 13 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {editingNickname ? (
          <form onSubmit={handleSaveNickname} className="chat-nickname-form">
            <input
              type="text"
              className="input"
              maxLength={32}
              minLength={2}
              required
              placeholder="Enter your nickname (e.g., Alex, Coder42)..."
              value={nicknameDraft}
              onChange={(e) => setNicknameDraft(e.target.value)}
              aria-label="Chat nickname"
            />
            <button type="submit" className="btn btn-primary">
              Join Chat
            </button>
          </form>
        ) : null}

        <div ref={listRef} className="chat-stream">
          {loading ? (
            <div className="muted" style={{ fontSize: 13, padding: '16px 0', textAlign: 'center' }}>
              Loading live chat...
            </div>
          ) : messages.length === 0 ? (
            <div className="muted" style={{ fontSize: 13, padding: '18px 0', textAlign: 'center' }}>
              No chat messages yet. Say hello to start the conversation!
            </div>
          ) : (
            messages.map((msg) => {
              const msgReactions = reactionsByMessage.get(msg.id);
              const isMine = msg.visitor_key === myVisitorKey;

              return (
                <div key={msg.id} className={`chat-bubble ${isMine ? 'mine' : ''}`}>
                  <div className="chat-bubble-head">
                    <strong style={{ fontSize: 13 }}>{msg.nickname}</strong>
                    <span className="timestamp" style={{ fontSize: 11 }}>
                      {formatExactTime(msg.created_at)}
                    </span>
                  </div>

                  <div className="chat-bubble-body">{msg.body}</div>

                  <div className="chat-bubble-footer">
                    <div className="reaction-row">
                      {CHAT_EMOJIS.map((emoji) => {
                        const info = msgReactions?.get(emoji);
                        if (!info || info.count === 0) return null;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            className={`reaction-pill ${info.mine ? 'active' : ''}`}
                            onClick={() => void handleToggleReaction(msg.id, emoji)}
                          >
                            <span>{emoji}</span>
                            <span>{info.count}</span>
                          </button>
                        );
                      })}

                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          className="reaction-add-btn"
                          onClick={() =>
                            setOpenPickerForId((prev) => (prev === msg.id ? null : msg.id))
                          }
                          aria-label="Add reaction"
                          title="React to message"
                        >
                          <SmilePlus size={13} />
                        </button>

                        {openPickerForId === msg.id && (
                          <div className="reaction-picker" role="menu">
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
                      </div>
                    </div>

                    {isAdmin && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {confirmDeleteId === msg.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => void handleDeleteChat(msg.id)}
                            >
                              Delete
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
                            onClick={() => setConfirmDeleteId(msg.id)}
                            aria-label="Delete chat message"
                            title="Delete chat message (Admin)"
                            style={{ color: 'var(--danger)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {!editingNickname && nickname && (
          <form onSubmit={(e) => void handleSend(e)} className="chat-compose-form">
            <input
              type="text"
              className="input"
              maxLength={1000}
              placeholder={`Message as ${nickname}...`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label="Chat message"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={sending || !body.trim()}
            >
              <Send size={14} />
              <span>{sending ? 'Sending...' : 'Send'}</span>
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
