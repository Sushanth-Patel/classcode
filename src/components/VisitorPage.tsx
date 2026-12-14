import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, ArrowUp, Inbox, MessageCircle, Search, Sparkles, X } from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabase';
import type { MessageFormat, MessageRow } from '../types';
import { MessageCard } from './MessageCard';
import { ReaderModal } from './ReaderModal';
import { SetupNotice } from './SetupNotice';

interface VisitorPageProps {
  messages: MessageRow[];
  spotlightMessage: MessageRow | null;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  latestArrival: MessageRow | null;
  isAdmin: boolean;
  onDismissArrival: () => void;
  onLoadMore: () => void;
  onDeleteMessage: (id: number, imagePath?: string | null) => Promise<void>;
  onJoinChat: () => void;
}

type FormatFilter = 'all' | MessageFormat;

export function VisitorPage({
  messages,
  spotlightMessage,
  loading,
  loadingMore,
  hasMore,
  error,
  latestArrival,
  isAdmin,
  onDismissArrival,
  onLoadMore,
  onDeleteMessage,
  onJoinChat,
}: VisitorPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [readerMessage, setReaderMessage] = useState<MessageRow | null>(null);

  useEffect(() => {
    if (!latestArrival) return;
    const timer = window.setTimeout(onDismissArrival, 7000);
    return () => window.clearTimeout(timer);
  }, [latestArrival, onDismissArrival]);

  const isFiltering = searchQuery.trim().length > 0 || formatFilter !== 'all';

  const historyMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((msg) => {
      if (!isFiltering && spotlightMessage && msg.id === spotlightMessage.id) {
        return false;
      }
      if (formatFilter !== 'all' && msg.format !== formatFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${msg.title ?? ''}\n${msg.source_filename ?? ''}\n${msg.author_name ?? ''}\n${msg.content}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [messages, spotlightMessage, isFiltering, formatFilter, searchQuery]);

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

  const showHistorySection = messages.length > 1 || isFiltering;

  return (
    <>
      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Unable to reach Supabase</strong>
            <div style={{ marginTop: 2 }}>{error}</div>
          </div>
        </div>
      )}

      {loading ? (
        <section className="card empty-state">
          <div className="muted">Loading live posts...</div>
        </section>
      ) : !spotlightMessage ? (
        <section className="card empty-state">
          <Inbox size={32} strokeWidth={1.6} />
          <div style={{ fontWeight: 600, color: 'var(--text)' }}>No public posts yet</div>
          <div className="muted" style={{ maxWidth: 440, fontSize: 14 }}>
            Published code, data, text, and pictures appear here automatically in real time.
          </div>
        </section>
      ) : (
        <>
          <section aria-label="Spotlight post">
            <MessageCard
              message={spotlightMessage}
              variant="spotlight"
              isAdmin={isAdmin}
              onOpenReader={setReaderMessage}
              onDelete={onDeleteMessage}
            />
          </section>

          {showHistorySection && (
            <section aria-label="Post history">
              <div className="section-header" style={{ justifyContent: 'flex-end' }}>
                <div className="toolbar">
                  <div className="search-box">
                    <Search size={14} className="search-icon" />
                    <input
                      type="search"
                      className="input"
                      placeholder="Search code, title, author, or file..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      aria-label="Search posts"
                    />
                  </div>

                  <div className="filter-tabs" role="tablist" aria-label="Filter by format">
                    {(['all', 'markdown', 'plain', 'code'] as FormatFilter[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        role="tab"
                        aria-selected={formatFilter === fmt}
                        className={`filter-tab ${formatFilter === fmt ? 'active' : ''}`}
                        onClick={() => setFormatFilter(fmt)}
                      >
                        {fmt === 'all' ? 'All' : fmt === 'plain' ? 'Plain' : fmt[0].toUpperCase() + fmt.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {historyMessages.length === 0 ? (
                <div className="card empty-state" style={{ padding: '28px 20px' }}>
                  <div className="muted" style={{ fontSize: 14 }}>
                    No loaded posts match your filter.
                  </div>
                </div>
              ) : (
                <div className="feed-list">
                  {historyMessages.map((msg) => (
                    <MessageCard
                      key={msg.id}
                      message={msg}
                      variant="feed"
                      isAdmin={isAdmin}
                      onOpenReader={setReaderMessage}
                      onDelete={onDeleteMessage}
                    />
                  ))}
                </div>
              )}

              {hasMore && (
                <div className="load-more-wrap">
                  <button
                    type="button"
                    className="btn"
                    disabled={loadingMore}
                    onClick={onLoadMore}
                  >
                    {loadingMore ? 'Loading...' : 'Load older posts'}
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}

      <section className="card join-chat-strip" aria-label="Open Class Chat">
        <div className="join-chat-strip-left">
          <span className="join-chat-strip-icon" aria-hidden="true">
            <MessageCircle size={18} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Class Chat</div>
            <div className="muted" style={{ fontSize: 13 }}>
              Open discussion room with reactions — enter your name or nickname to join.
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-primary" onClick={onJoinChat}>
          <MessageCircle size={14} />
          <span>Join Chat</span>
          <ArrowRight size={14} />
        </button>
      </section>

      {latestArrival && (
        <div className="arrival-toast" role="status">
          <Sparkles size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {latestArrival.is_admin_post ? 'New dispatch from Admin' : 'New approved share'}
            </div>
            <div
              className="muted"
              style={{
                fontSize: 12,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {latestArrival.title || latestArrival.source_filename || (latestArrival.image_url ? 'Picture' : latestArrival.content.slice(0, 60))}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              onDismissArrival();
            }}
          >
            <ArrowUp size={12} /> Top
          </button>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onDismissArrival}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <ReaderModal message={readerMessage} onClose={() => setReaderMessage(null)} />
    </>
  );
}
