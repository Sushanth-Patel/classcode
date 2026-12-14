import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  MessageCircle,
  SendHorizontal,
  SmilePlus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { formatClockTime, formatExactTime } from '../lib/formatTime';
import {
  deleteChatMessage,
  fetchChatMessages,
  fetchChatReactions,
  getPlatformUsername,
  isSupabaseConfigured,
  sendChatMessage,
  setChatReaction,
  supabase,
} from '../lib/supabase';
import {
  CHAT_EMOJIS,
  type ChatEmoji,
  type ChatMessageRow,
  type ChatReactionRow,
} from '../types';
import { SetupNotice } from './SetupNotice';

interface ChatPageProps {
  session: Session;
  isAdmin: boolean;
  onlineCount: number;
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

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderTextWithMentions(body: string, participantNames: string[]) {
  const unique = Array.from(new Set(participantNames.filter((n) => n.trim().length >= 2)));
  unique.sort((a, b) => b.length - a.length);

  const mentionAlternatives = unique.map((n) => `@${escapeRegExp(n)}`);
  mentionAlternatives.push('@[A-Za-z0-9_.-]{2,32}');
  const regex = new RegExp(`(${mentionAlternatives.join('|')})`, 'gi');

  const parts = body.split(regex);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span key={idx} className="wa-mention">
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

interface ActiveMention {
  startIndex: number;
  query: string;
}

function getActiveMentionAtCursor(text: string, cursorPos: number): ActiveMention | null {
  const before = text.slice(0, cursorPos);
  const match = before.match(/(?:^|\s)@([^\n@]{0,24})$/);
  if (!match) return null;
  const atOffset = before.lastIndexOf('@');
  if (atOffset < 0) return null;
  return {
    startIndex: atOffset,
    query: match[1].toLowerCase(),
  };
}

interface ReactorEntry {
  name: string;
  mine: boolean;
}

interface EmojiReactionGroup {
  emoji: ChatEmoji;
  reactors: ReactorEntry[];
}

export function ChatPage({
  session,
  isAdmin,
  onlineCount,
  onBackHome,
}: ChatPageProps) {
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [reactions, setReactions] = useState<ChatReactionRow[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [body, setBody] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPicker, setOpenPicker] = useState<{
    id: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const myUserId = session.user.id;
  const displayName = useMemo(() => getPlatformUsername(session.user), [session.user]);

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
              const filtered = prev.filter(
                (r) =>
                  !(r.message_id === added.message_id && r.user_id === added.user_id) &&
                  r.id !== added.id,
              );
              return [...filtered, added];
            });
          } else if (payload.eventType === 'DELETE') {
            const removed = payload.old as Partial<ChatReactionRow>;
            if (typeof removed.id === 'number') {
              setReactions((prev) => prev.filter((r) => r.id !== removed.id));
            } else {
              void loadChat({ silent: true });
            }
          } else {
            void loadChat({ silent: true });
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
    if (openPicker === null) return;
    const closePicker = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.wa-reaction-anchor')) return;
      setOpenPicker(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPicker(null);
    };
    window.addEventListener('click', closePicker);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closePicker);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openPicker]);

  const participantNames = useMemo(() => {
    const names = new Set<string>();
    if (displayName) names.add(displayName);
    for (let i = messages.length - 1; i >= 0; i--) {
      const n = messages[i].nickname.trim();
      if (n) names.add(n);
    }
    for (const r of reactions) {
      const n = r.reactor_name?.trim();
      if (n) names.add(n);
    }
    return Array.from(names);
  }, [messages, reactions, displayName]);

  const activeMention = useMemo(
    () => getActiveMentionAtCursor(body, cursorPos),
    [body, cursorPos],
  );

  const mentionSuggestions = useMemo(() => {
    if (!activeMention) return [];
    return participantNames
      .filter((n) => n.toLowerCase().includes(activeMention.query))
      .slice(0, 6);
  }, [activeMention, participantNames]);

  const reactionSummaryByMessage = useMemo(() => {
    const sorted = [...reactions].sort((a, b) => {
      const timeDiff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.id - b.id;
    });

    const summary = new Map<
      number,
      { myEmoji: ChatEmoji | null; groups: EmojiReactionGroup[] }
    >();

    for (const r of sorted) {
      let entry = summary.get(r.message_id);
      if (!entry) {
        entry = { myEmoji: null, groups: [] };
        summary.set(r.message_id, entry);
      }

      const isMine = r.user_id === myUserId;
      if (isMine) {
        entry.myEmoji = r.emoji;
      }

      let group = entry.groups.find((g) => g.emoji === r.emoji);
      if (!group) {
        group = { emoji: r.emoji, reactors: [] };
        entry.groups.push(group);
      }

      group.reactors.push({
        name: r.reactor_name?.trim() || 'Member',
        mine: isMine,
      });
    }

    return summary;
  }, [reactions, myUserId]);

  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  };

  const applyMentionSelection = (targetName: string) => {
    const el = textareaRef.current;
    const mention = getActiveMentionAtCursor(body, el ? el.selectionStart : cursorPos);
    const mentionText = `@${targetName} `;

    let nextBody: string;
    let nextCursor: number;

    if (mention) {
      const beforeAt = body.slice(0, mention.startIndex);
      const afterCaret = body.slice(el ? el.selectionStart : cursorPos);
      nextBody = `${beforeAt}${mentionText}${afterCaret}`;
      nextCursor = beforeAt.length + mentionText.length;
    } else {
      const sep = body.length > 0 && !/\s$/.test(body) ? ' ' : '';
      nextBody = `${body}${sep}${mentionText}`;
      nextCursor = nextBody.length;
    }

    setBody(nextBody);
    setCursorPos(nextCursor);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        resizeTextarea(textareaRef.current);
      }
    });
  };

  const tagUserInComposer = (targetName: string) => {
    const mentionText = `@${targetName} `;
    const sep = body.length > 0 && !/\s$/.test(body) ? ' ' : '';
    const nextBody = `${body}${sep}${mentionText}`;
    setBody(nextBody);
    setCursorPos(nextBody.length);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextBody.length, nextBody.length);
        resizeTextarea(textareaRef.current);
      }
    });
  };

  const toggleReactionPicker = (msgId: number, buttonEl: HTMLButtonElement) => {
    if (openPicker?.id === msgId) {
      setOpenPicker(null);
      return;
    }
    const containerTop = scrollRef.current?.getBoundingClientRect().top ?? 0;
    const btnTop = buttonEl.getBoundingClientRect().top;
    const headroom = btnTop - containerTop;
    setOpenPicker({
      id: msgId,
      placement: headroom < 68 ? 'bottom' : 'top',
    });
  };

  const submitMessage = async () => {
    setError(null);
    if (!body.trim() || sending) return;

    setSending(true);
    try {
      const inserted = await sendChatMessage(body);
      setBody('');
      setCursorPos(0);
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

  const handleSelectReaction = async (messageId: number, emoji: ChatEmoji) => {
    setError(null);
    const currentEmoji = reactionSummaryByMessage.get(messageId)?.myEmoji ?? null;
    setOpenPicker(null);

    setReactions((prev) => {
      const withoutMine = prev.filter(
        (r) => !(r.message_id === messageId && r.user_id === myUserId),
      );
      if (currentEmoji === emoji) {
        return withoutMine;
      }
      const optimistic: ChatReactionRow = {
        id: Date.now(),
        message_id: messageId,
        emoji,
        user_id: myUserId,
        reactor_name: displayName,
        created_at: new Date().toISOString(),
      };
      return [...withoutMine, optimistic];
    });

    try {
      await setChatReaction(messageId, emoji, displayName);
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

          <div
            className="wa-user-badge"
            title="Signed in with your platform account"
          >
            <User size={13} />
            <span className="wa-nick-text">{displayName}</span>
          </div>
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
          {loading ? (
            <div className="wa-empty-note">Loading messages...</div>
          ) : messages.length === 0 ? (
            <div className="wa-empty-note">
              No messages yet. Say hello to start the chat!
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const isMine = msg.user_id === myUserId;
              const isGroupedWithPrev =
                Boolean(prevMsg) && prevMsg!.user_id === msg.user_id;

              const reactionSummary = reactionSummaryByMessage.get(msg.id);
              const reactionGroups = reactionSummary?.groups ?? [];
              const myEmoji = reactionSummary?.myEmoji ?? null;
              const pickerOpenHere = openPicker?.id === msg.id;

              return (
                <div
                  key={msg.id}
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
                      <button
                        type="button"
                        className="wa-sender-name"
                        style={{ color: isMine ? '#0f766e' : getSenderColor(msg.nickname) }}
                        onClick={() => tagUserInComposer(msg.nickname)}
                        title={`Mention @${msg.nickname}`}
                      >
                        @{msg.nickname}
                      </button>

                      <div className="wa-bubble-content">
                        <span className="wa-text">
                          {renderTextWithMentions(msg.body, participantNames)}
                        </span>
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

                      {reactionGroups.length > 0 && (
                        <div className="wa-reactions">
                          {reactionGroups.map((group) => {
                            const iReactedWithThis = group.reactors.some((r) => r.mine);
                            return (
                              <button
                                key={group.emoji}
                                type="button"
                                className={`wa-reaction-card ${iReactedWithThis ? 'active' : ''}`}
                                onClick={() => void handleSelectReaction(msg.id, group.emoji)}
                                title={
                                  iReactedWithThis
                                    ? 'Click to remove your reaction'
                                    : 'Click to react with this emoji'
                                }
                              >
                                <span className="wa-react-emoji">{group.emoji}</span>
                                {group.reactors.length === 1 ? (
                                  <span className="wa-react-single">
                                    {group.reactors[0].name}
                                  </span>
                                ) : (
                                  <ol className="wa-react-list">
                                    {group.reactors.map((reactor, rIdx) => (
                                      <li
                                        key={`${group.emoji}-${rIdx}`}
                                        className={reactor.mine ? 'mine' : ''}
                                      >
                                        {reactor.name}
                                      </li>
                                    ))}
                                  </ol>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {pickerOpenHere && (
                      <div
                        className={`wa-reaction-picker ${
                          openPicker.placement === 'bottom' ? 'below' : 'above'
                        }`}
                        role="menu"
                      >
                        {CHAT_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            className={`reaction-pick-item ${myEmoji === emoji ? 'selected' : ''}`}
                            onClick={() => void handleSelectReaction(msg.id, emoji)}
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
                        onClick={(e) => toggleReactionPicker(msg.id, e.currentTarget)}
                        aria-label="React to message"
                        title="React (one per person)"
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

          {mentionSuggestions.length > 0 && (
            <div className="wa-mention-bar" role="listbox" aria-label="Mention user">
              {mentionSuggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="wa-mention-option"
                  onClick={() => applyMentionSelection(name)}
                >
                  @{name}
                </button>
              ))}
            </div>
          )}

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
                placeholder={`Message as @${displayName} (type @ to tag)...`}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setCursorPos(e.target.selectionStart ?? e.target.value.length);
                  resizeTextarea(e.currentTarget);
                }}
                onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? body.length)}
                onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? body.length)}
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
        </footer>
      </div>
    </div>
  );
}
