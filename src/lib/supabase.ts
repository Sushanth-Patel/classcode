import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MessageDraft, MessageRow, TrafficStats } from '../types';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  ''
).trim();

function isValidConfig(url: string, key: string): boolean {
  if (!url || !key) return false;
  if (url.includes('your-project-ref') || key.includes('your_key_here')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured = isValidConfig(supabaseUrl, supabaseKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

export const PAGE_SIZE = 20;

export async function fetchPinnedMessage(): Promise<MessageRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('status', 'approved')
    .eq('is_pinned', true)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data as MessageRow | null;
}

export async function fetchApprovedMessagesPage(
  cursorId?: number,
  limit = PAGE_SIZE,
): Promise<{
  items: MessageRow[];
  hasMore: boolean;
}> {
  if (!supabase) return { items: [], hasMore: false };

  let query = supabase
    .from('messages')
    .select('*')
    .eq('status', 'approved')
    .order('id', { ascending: false })
    .limit(limit + 1);

  if (typeof cursorId === 'number') {
    query = query.lt('id', cursorId);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as MessageRow[];
  const hasMore = rows.length > limit;
  return {
    items: hasMore ? rows.slice(0, limit) : rows,
    hasMore,
  };
}

export async function fetchAdminMessagesPage(
  cursorId?: number,
  limit = 40,
): Promise<{
  items: MessageRow[];
  hasMore: boolean;
}> {
  if (!supabase) return { items: [], hasMore: false };

  let query = supabase
    .from('messages')
    .select('*')
    .order('id', { ascending: false })
    .limit(limit + 1);

  if (typeof cursorId === 'number') {
    query = query.lt('id', cursorId);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as MessageRow[];
  const hasMore = rows.length > limit;
  return {
    items: hasMore ? rows.slice(0, limit) : rows,
    hasMore,
  };
}

export async function fetchPendingSubmissions(): Promise<MessageRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('status', 'pending')
    .order('id', { ascending: false });

  if (error) throw error;
  return (data ?? []) as MessageRow[];
}

export async function fetchMySubmissions(userId: string): Promise<MessageRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('author_id', userId)
    .order('id', { ascending: false });

  if (error) throw error;
  return (data ?? []) as MessageRow[];
}

export async function checkIsAdmin(userId: string): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return Boolean(data);
}

export async function publishAdminMessage(
  draft: MessageDraft,
  adminId: string,
  authorName?: string,
): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  if (draft.is_pinned) {
    const { error: unpinErr } = await supabase
      .from('messages')
      .update({ is_pinned: false })
      .eq('is_pinned', true);
    if (unpinErr) throw unpinErr;
  }

  const payload = {
    title: draft.title.trim() || null,
    content: draft.content,
    format: draft.format,
    source_filename: draft.source_filename?.trim() || null,
    is_pinned: draft.is_pinned,
    status: 'approved',
    is_admin_post: true,
    author_id: adminId,
    author_name: authorName?.trim() || 'Admin',
    reviewed_at: new Date().toISOString(),
    reviewed_by: adminId,
  };

  const { data, error } = await supabase
    .from('messages')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw error;
  return data as MessageRow;
}

export async function submitUserRequest(
  draft: Omit<MessageDraft, 'is_pinned'>,
  userId: string,
  authorName: string,
): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const payload = {
    title: draft.title.trim() || null,
    content: draft.content,
    format: draft.format,
    source_filename: draft.source_filename?.trim() || null,
    is_pinned: false,
    status: 'pending',
    is_admin_post: false,
    author_id: userId,
    author_name: authorName.trim().slice(0, 120) || 'Community Member',
  };

  const { data, error } = await supabase
    .from('messages')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw error;
  return data as MessageRow;
}

export async function updatePendingSubmission(
  id: number,
  draft: Omit<MessageDraft, 'is_pinned'>,
): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const payload = {
    title: draft.title.trim() || null,
    content: draft.content,
    format: draft.format,
    source_filename: draft.source_filename?.trim() || null,
  };

  const { data, error } = await supabase
    .from('messages')
    .update(payload)
    .eq('id', id)
    .eq('status', 'pending')
    .select('*')
    .single();

  if (error) throw error;
  return data as MessageRow;
}

export async function updateMessage(id: number, draft: MessageDraft): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  if (draft.is_pinned) {
    const { error: unpinErr } = await supabase
      .from('messages')
      .update({ is_pinned: false })
      .eq('is_pinned', true)
      .neq('id', id);
    if (unpinErr) throw unpinErr;
  }

  const payload = {
    title: draft.title.trim() || null,
    content: draft.content,
    format: draft.format,
    source_filename: draft.source_filename?.trim() || null,
    is_pinned: draft.is_pinned,
  };

  const { data, error } = await supabase
    .from('messages')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data as MessageRow;
}

export async function reviewSubmission(
  id: number,
  decision: 'approved' | 'rejected',
  adminId: string,
  options?: {
    adminNote?: string;
    isPinned?: boolean;
  },
): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const shouldPin = decision === 'approved' && Boolean(options?.isPinned);
  if (shouldPin) {
    const { error: unpinErr } = await supabase
      .from('messages')
      .update({ is_pinned: false })
      .eq('is_pinned', true)
      .neq('id', id);
    if (unpinErr) throw unpinErr;
  }

  const payload = {
    status: decision,
    is_pinned: shouldPin,
    admin_note: options?.adminNote?.trim() || null,
    reviewed_at: new Date().toISOString(),
    reviewed_by: adminId,
  };

  const { data, error } = await supabase
    .from('messages')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data as MessageRow;
}

export async function toggleMessagePin(id: number, shouldPin: boolean): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('set_message_pin', {
    target_id: id,
    should_pin: shouldPin,
  });
  if (error) throw error;
}

export async function deleteMessage(id: number): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('messages').delete().eq('id', id);
  if (error) throw error;
}

function getOrCreateVisitorKey(): string {
  const storageKey = 'codeshare_visitor_key';
  const existing = window.localStorage.getItem(storageKey);
  if (existing && existing.length >= 8 && existing.length <= 80) {
    return existing;
  }
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  window.localStorage.setItem(storageKey, generated);
  return generated;
}

export async function recordPageVisit(visitPath: string): Promise<void> {
  if (!supabase || typeof window === 'undefined') return;
  const cleanPath = visitPath.slice(0, 120) || '/';
  const sessionDedupeKey = `codeshare_visit_logged:${cleanPath}`;
  if (window.sessionStorage.getItem(sessionDedupeKey)) return;

  try {
    const visitorKey = getOrCreateVisitorKey();
    window.sessionStorage.setItem(sessionDedupeKey, '1');
    await supabase.from('page_visits').insert({
      visit_path: cleanPath,
      visitor_key: visitorKey,
    });
  } catch {
    // Analytics must never interrupt page usage
  }
}

export async function fetchTrafficStats(
  daysBack = 30,
  monthsBack = 12,
): Promise<TrafficStats> {
  if (!supabase) {
    return {
      today_visits: 0,
      today_unique: 0,
      month_visits: 0,
      month_unique: 0,
      total_visits: 0,
      total_unique: 0,
      daily: [],
      monthly: [],
    };
  }

  const { data, error } = await supabase.rpc('get_traffic_stats', {
    days_back: daysBack,
    months_back: monthsBack,
  });
  if (error) throw error;
  return data as TrafficStats;
}
