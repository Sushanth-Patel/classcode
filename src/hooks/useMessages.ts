import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchApprovedMessagesPage,
  fetchPinnedMessage,
  isSupabaseConfigured,
  PAGE_SIZE,
  supabase,
} from '../lib/supabase';
import type { MessageRow, RealtimeState } from '../types';

function sortByIdDesc(rows: MessageRow[]): MessageRow[] {
  return [...rows].sort((a, b) => b.id - a.id);
}

function upsertRow(list: MessageRow[], row: MessageRow): MessageRow[] {
  const index = list.findIndex((item) => item.id === row.id);
  if (index === -1) {
    return sortByIdDesc([row, ...list]);
  }
  const next = [...list];
  next[index] = row;
  return sortByIdDesc(next);
}

export function useMessages(options?: { trackArrivals?: boolean }) {
  const trackArrivals = options?.trackArrivals ?? true;

  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<MessageRow | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [realtimeState, setRealtimeState] = useState<RealtimeState>(
    isSupabaseConfigured ? 'connecting' : 'offline',
  );
  const [latestArrival, setLatestArrival] = useState<MessageRow | null>(null);

  const initialLoadDoneRef = useRef(false);
  const messagesRef = useRef<MessageRow[]>([]);
  messagesRef.current = messages;

  const refresh = useCallback(async (opts?: { silent?: boolean }) => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      setRealtimeState('offline');
      return;
    }

    if (!opts?.silent) {
      setLoading(true);
    }

    try {
      const [pinned, page] = await Promise.all([
        fetchPinnedMessage(),
        fetchApprovedMessagesPage(undefined, PAGE_SIZE),
      ]);

      setPinnedMessage(pinned);
      setMessages(page.items);
      setHasMore(page.hasMore);
      setError(null);
      initialLoadDoneRef.current = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load messages.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase || loadingMore || !hasMore) return;
    const current = messagesRef.current;
    const lastRow = current[current.length - 1];
    if (!lastRow) return;

    setLoadingMore(true);
    try {
      const page = await fetchApprovedMessagesPage(lastRow.id, PAGE_SIZE);
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const appended = page.items.filter((m) => !existingIds.has(m.id));
        return [...prev, ...appended];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load older messages.';
      setError(message);
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const client = supabase;
    let disposed = false;

    setRealtimeState('connecting');

    const channel = client
      .channel('classcode-approved-feed')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          if (disposed) return;

          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as MessageRow;
            if (inserted.status !== 'approved') return;

            setMessages((prev) => upsertRow(prev, inserted));
            if (inserted.is_pinned) {
              setPinnedMessage(inserted);
            }
            if (trackArrivals && initialLoadDoneRef.current) {
              setLatestArrival(inserted);
            }
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as MessageRow;
            const wasInFeed = messagesRef.current.some((m) => m.id === updated.id);

            if (updated.status === 'approved') {
              setMessages((prev) => upsertRow(prev, updated));
              setPinnedMessage((prevPinned) => {
                if (updated.is_pinned) return updated;
                if (prevPinned?.id === updated.id) return null;
                return prevPinned;
              });
              if (!wasInFeed && trackArrivals && initialLoadDoneRef.current) {
                setLatestArrival(updated);
              }
            } else {
              // Item moved back to pending or rejected -> remove from public feed
              setMessages((prev) => prev.filter((item) => item.id !== updated.id));
              setPinnedMessage((prevPinned) =>
                prevPinned?.id === updated.id ? null : prevPinned,
              );
            }
          } else if (payload.eventType === 'DELETE') {
            const deleted = payload.old as Partial<MessageRow>;
            if (typeof deleted.id === 'number') {
              const deletedId = deleted.id;
              setMessages((prev) => prev.filter((item) => item.id !== deletedId));
              setPinnedMessage((prevPinned) =>
                prevPinned?.id === deletedId ? null : prevPinned,
              );
              setLatestArrival((prev) => (prev?.id === deletedId ? null : prev));
            } else {
              void refresh({ silent: true });
            }
          }
        },
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          setRealtimeState('live');
          if (initialLoadDoneRef.current) {
            void refresh({ silent: true });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeState('reconnecting');
        } else if (status === 'CLOSED') {
          setRealtimeState('offline');
        }
      });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refresh({ silent: true });
      }
    };

    const handleOnline = () => {
      void refresh({ silent: true });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      void client.removeChannel(channel);
    };
  }, [refresh, trackArrivals]);

  // Automatic silent background sync so visitors stay updated even across proxies
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const intervalMs = realtimeState === 'live' ? 20_000 : 10_000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh({ silent: true });
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [realtimeState, refresh]);

  const spotlightMessage = pinnedMessage ?? messages[0] ?? null;

  return {
    messages,
    pinnedMessage,
    spotlightMessage,
    loading,
    loadingMore,
    hasMore,
    error,
    realtimeState,
    latestArrival,
    dismissLatestArrival: () => setLatestArrival(null),
    refresh,
    loadMore,
  };
}
