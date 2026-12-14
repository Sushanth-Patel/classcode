import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getExtension, validateImageFile } from './fileUtils';
import { containsAbusiveLanguage } from './profanityFilter';
import type {
  ChatEmoji,
  ChatMessageRow,
  ChatReactionRow,
  MessageDraft,
  MessageRow,
  TrafficStats,
} from '../types';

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
const IMAGE_BUCKET = 'post-images';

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

export function getPlatformUsername(user: {
  email?: string;
  user_metadata?: Record<string, unknown>;
} | null | undefined): string {
  const metaName =
    typeof user?.user_metadata?.display_name === 'string'
      ? user.user_metadata.display_name.trim()
      : '';
  if (metaName.length >= 2) return metaName.slice(0, 60);
  const emailPrefix = user?.email?.split('@')[0]?.trim() ?? '';
  if (emailPrefix.length >= 2) return emailPrefix.slice(0, 60);
  return 'Member';
}

export async function registerUserInstant(
  displayName: string,
  email: string,
  password: string,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim();

  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error('Display name must be between 2 and 60 characters.');
  }
  if (containsAbusiveLanguage(cleanName)) {
    throw new Error('Abusive or inappropriate words are not allowed in display names.');
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/register-user`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
    },
    body: JSON.stringify({
      displayName: cleanName,
      email: cleanEmail,
      password,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    user_id?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(body.error || 'Registration failed.');
  }

  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (signInErr) {
    throw new Error(signInErr.message);
  }
}

export async function signInUnified(
  identifier: string,
  password: string,
): Promise<{ isAdmin: boolean }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const trimmed = identifier.trim();

  if (!trimmed.includes('@') || trimmed.toLowerCase() === 'sushanthpatel.admin@classcode.app') {
    const res = await fetch(`${supabaseUrl}/functions/v1/admin-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
      },
      body: JSON.stringify({ identifier: trimmed, password }),
    });

    const body = (await res.json().catch(() => ({}))) as {
      token_hash?: string;
      error?: string;
    };

    if (!res.ok || !body.token_hash) {
      throw new Error(body.error || 'Invalid login credentials.');
    }

    const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
      token_hash: body.token_hash,
      type: 'email',
    });

    if (otpErr || !otpData.user) {
      throw new Error(otpErr?.message || 'Failed to establish session.');
    }

    const admin = await checkIsAdmin(otpData.user.id);
    return { isAdmin: admin };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: trimmed,
    password,
  });

  if (error || !data.user) {
    throw new Error(error?.message || 'Invalid login credentials.');
  }

  const admin = await checkIsAdmin(data.user.id);
  return { isAdmin: admin };
}

export async function changeAdminPassword(
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Your session has expired. Please log in again.');
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/admin-change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ oldPassword, newPassword }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
  };

  if (!res.ok || !body.success) {
    throw new Error(body.error || 'Failed to change password.');
  }
}

export async function uploadPostImage(
  file: File,
  userId: string,
): Promise<{ imageUrl: string; imagePath: string }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  validateImageFile(file);

  const extFromName = getExtension(file.name);
  const extFromMime = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  const ext = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extFromName)
    ? extFromName
    : extFromMime;

  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const imagePath = `${userId}/${uniqueId}.${ext}`;
  const { error: uploadErr } = await supabase.storage
    .from(IMAGE_BUCKET)
    .upload(imagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    });

  if (uploadErr) throw uploadErr;

  const { data } = supabase.storage.from(IMAGE_BUCKET).getPublicUrl(imagePath);
  return {
    imageUrl: data.publicUrl,
    imagePath,
  };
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
    image_url: draft.image_url,
    image_path: draft.image_path,
    is_pinned: draft.is_pinned,
    status: 'approved',
    is_admin_post: true,
    author_id: adminId,
    author_name: authorName?.trim() || 'Sushanth Patel',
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
    image_url: draft.image_url,
    image_path: draft.image_path,
    is_pinned: false,
    status: 'pending',
    is_admin_post: false,
    author_id: userId,
    author_name: authorName.trim().slice(0, 120) || 'Member',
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
    image_url: draft.image_url,
    image_path: draft.image_path,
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
    image_url: draft.image_url,
    image_path: draft.image_path,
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

export async function deleteMessage(id: number, imagePath?: string | null): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('messages').delete().eq('id', id);
  if (error) throw error;

  if (imagePath) {
    await supabase.storage.from(IMAGE_BUCKET).remove([imagePath]).catch(() => undefined);
  }
}

export function getOrCreateVisitorKey(): string {
  const storageKey = 'classcode_visitor_key';
  const fromSession = window.sessionStorage.getItem(storageKey);
  const fromLocal = window.localStorage.getItem(storageKey);
  const existing = fromSession || fromLocal;

  if (existing && existing.length >= 8 && existing.length <= 80) {
    window.sessionStorage.setItem(storageKey, existing);
    window.localStorage.setItem(storageKey, existing);
    return existing;
  }

  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  window.sessionStorage.setItem(storageKey, generated);
  window.localStorage.setItem(storageKey, generated);
  return generated;
}

export async function recordPageVisit(visitPath: string): Promise<void> {
  if (!supabase || typeof window === 'undefined') return;
  const cleanPath = visitPath.slice(0, 120) || '/';
  // Count at most one visit per browser tab session so intra-app route switches do not inflate counts
  const sessionKey = 'classcode_session_visited';
  if (window.sessionStorage.getItem(sessionKey)) {
    return;
  }
  window.sessionStorage.setItem(sessionKey, '1');

  try {
    const visitorKey = getOrCreateVisitorKey();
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

export async function fetchChatMessages(limit = 60): Promise<ChatMessageRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .order('id', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return ((data ?? []) as ChatMessageRow[]).reverse();
}

export async function fetchChatReactions(messageIds: number[]): Promise<ChatReactionRow[]> {
  if (!supabase || messageIds.length === 0) return [];
  const { data, error } = await supabase
    .from('chat_reactions')
    .select('*')
    .in('message_id', messageIds)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;
  return (data ?? []) as ChatReactionRow[];
}

export async function sendChatMessage(body: string): Promise<ChatMessageRow> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    throw new Error('Please log in to send chat messages.');
  }

  const cleanNick = getPlatformUsername(userData.user);
  const cleanBody = body.trim();

  if (cleanNick.length < 2 || cleanNick.length > 60) {
    throw new Error('Display name must be between 2 and 60 characters.');
  }
  if (!cleanBody || cleanBody.length > 1000) {
    throw new Error('Chat message must be between 1 and 1,000 characters.');
  }
  if (containsAbusiveLanguage(cleanNick)) {
    throw new Error('Abusive or inappropriate words are not allowed in display names.');
  }
  if (containsAbusiveLanguage(cleanBody)) {
    throw new Error('Please keep the chat respectful. Abusive words are strictly blocked.');
  }

  const { data, error } = await supabase
    .from('chat_messages')
    .insert({
      user_id: userData.user.id,
      nickname: cleanNick,
      body: cleanBody,
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Unable to send chat message.');
  }

  return data as ChatMessageRow;
}

export async function setChatReaction(
  messageId: number,
  emoji: ChatEmoji,
  reactorName: string,
): Promise<'added' | 'switched' | 'removed'> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const cleanName = reactorName.trim();

  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error('Username must be between 2 and 60 characters.');
  }
  if (containsAbusiveLanguage(cleanName)) {
    throw new Error('Abusive or inappropriate words are not allowed in usernames.');
  }

  const { data, error } = await supabase.rpc('set_chat_reaction', {
    target_message_id: messageId,
    target_emoji: emoji,
    target_reactor_name: cleanName,
  });

  if (error) {
    throw new Error(error.message || 'Could not update reaction.');
  }
  return (data as 'added' | 'switched' | 'removed') ?? 'added';
}

export async function deleteChatMessage(id: number): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('chat_messages').delete().eq('id', id);
  if (error) throw error;
}
