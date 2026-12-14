import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowUp, Inbox, Search, Sparkles, X } from 'lucide-react';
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
  onDismissArrival: () => void;
  onLoadMore: () => void;
  onNavigateAdmin: () => void;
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
  onDismissArrival,
  onLoadMore,
  onNavigateAdmin,
}: VisitorPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [readerMessage, setReaderMessage] = useState<MessageRow | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-dismiss live arrival toast after 7 seconds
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
      const haystack = `${msg.title ?? ''}\n${msg.source_filename ?? ''}\n${msg.content}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [messages, spotlightMessage, isFiltering, formatFilter, searchQuery]);

  if (!isSupabaseConfigured) {
    return <SetupNotice />;
  }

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
          <div className="muted">Loading live messages...</div>
        </section>
      ) : !spotlightMessage ? (
        <section className="card empty-state">
          <Inbox size={32} strokeWidth={1.6} />
          <div style={{ fontWeight: 600, color: 'var(--text)' }}>No messages published yet</div>
          <div className="muted" style={{ maxWidth: 420, fontSize: 14 }}>
            Once the admin sends a message or uploads a text file, it appears here immediately without redeploying.
          </div>
          <a
            href="/admin/"
            className="btn btn-primary"
            style={{ marginTop: 6 }}
            onClick={(e) => {
              e.preventDefault();
              onNavigateAdmin();
            }}
          >
            Go to Admin Console
          </a>
        </section>
      ) : (
        <>
          <section aria-label="Spotlight message">
            <MessageCard
              message={spotlightMessage}
              variant="spotlight"
              nowMs={nowMs}
              onOpenReader={setReaderMessage}
            />
          </section>

          <section aria-label="Message history">
            <div className="section-header">
              <h2 className="section-title">
                <span>Message History</span>
                <span className="count-pill">{historyMessages.length}</span>
              </h2>

              <div className="toolbar">
                <div className="search-box">
                  <Search size={14} className="search-icon" />
                  <input
                    type="search"
                    className="input"
                    placeholder="Search text, title, or filename..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search message history"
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
                  {isFiltering
                    ? 'No loaded messages match your filter.'
                    : 'Older dispatches will appear here as the admin publishes more messages.'}
                </div>
              </div>
            ) : (
              <div className="feed-list">
                {historyMessages.map((msg) => (
                  <MessageCard
                    key={msg.id}
                    message={msg}
                    variant="feed"
                    nowMs={nowMs}
                    onOpenReader={setReaderMessage}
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
                  {loadingMore ? 'Loading...' : 'Load older messages'}
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {latestArrival && (
        <div className="arrival-toast" role="status">
          <Sparkles size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>New message from Admin</div>
            <div
              className="muted"
              style={{
                fontSize: 12,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {latestArrival.title || latestArrival.source_filename || latestArrival.content.slice(0, 60)}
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
