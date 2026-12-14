import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MessageDraft, MessageRow } from '../types';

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
    .eq('is_pinned', true)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data as MessageRow | null;
}

export async function fetchMessagesPage(cursorId?: number, limit = PAGE_SIZE): Promise<{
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

export async function publishMessage(draft: MessageDraft, authorId: string): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  // If pinning the new message, clear any existing pin first so only one spotlight pin is active.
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
    author_id: authorId,
  };

  const { data, error } = await supabase
    .from('messages')
    .insert(payload)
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
