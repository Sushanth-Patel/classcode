export type MessageFormat = 'markdown' | 'plain' | 'code';
export type MessageStatus = 'pending' | 'approved' | 'rejected';

export interface MessageRow {
  id: number;
  title: string | null;
  content: string;
  format: MessageFormat;
  source_filename: string | null;
  image_url: string | null;
  image_path: string | null;
  is_pinned: boolean;
  status: MessageStatus;
  is_admin_post: boolean;
  author_id: string | null;
  author_name: string | null;
  admin_note: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageDraft {
  title: string;
  content: string;
  format: MessageFormat;
  source_filename: string | null;
  image_url: string | null;
  image_path: string | null;
  is_pinned: boolean;
}

export type RealtimeState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface DailyTrafficPoint {
  day: string;
  visits: number;
  unique_visitors: number;
}

export interface MonthlyTrafficPoint {
  month: string;
  visits: number;
  unique_visitors: number;
}

export interface TrafficStats {
  today_visits: number;
  today_unique: number;
  month_visits: number;
  month_unique: number;
  total_visits: number;
  total_unique: number;
  daily: DailyTrafficPoint[];
  monthly: MonthlyTrafficPoint[];
}

export const CHAT_EMOJIS = ['👍', '❤️', '🔥', '👏', '😂', '💡'] as const;
export type ChatEmoji = (typeof CHAT_EMOJIS)[number];

export interface ChatMessageRow {
  id: number;
  nickname: string;
  body: string;
  visitor_key: string;
  created_at: string;
}

export interface ChatReactionRow {
  id: number;
  message_id: number;
  emoji: ChatEmoji;
  visitor_key: string;
  reactor_name: string;
  created_at: string;
}
