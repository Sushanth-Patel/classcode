export type MessageFormat = 'markdown' | 'plain' | 'code';

export interface MessageRow {
  id: number;
  title: string | null;
  content: string;
  format: MessageFormat;
  source_filename: string | null;
  is_pinned: boolean;
  author_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageDraft {
  title: string;
  content: string;
  format: MessageFormat;
  source_filename: string | null;
  is_pinned: boolean;
}

export type RealtimeState = 'connecting' | 'live' | 'reconnecting' | 'offline';
