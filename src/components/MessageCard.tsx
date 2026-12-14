import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FileText,
  Maximize2,
  Pin,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { copyTextToClipboard, downloadMessageAsFile } from '../lib/fileUtils';
import { formatExactTime, formatRelativeTime } from '../lib/formatTime';
import type { MessageFormat, MessageRow } from '../types';
import { MessageBody } from './MessageBody';

interface MessageCardProps {
  message: MessageRow;
  variant: 'spotlight' | 'feed';
  nowMs: number;
  onOpenReader: (message: MessageRow) => void;
}

const FORMAT_LABELS: Record<MessageFormat, string> = {
  markdown: 'Markdown',
  plain: 'Plain Text',
  code: 'Code',
};

function isContentLong(content: string, variant: 'spotlight' | 'feed'): boolean {
  const lines = content.split('\n').length;
  if (variant === 'spotlight') {
    return lines > 36 || content.length > 4200;
  }
  return lines > 14 || content.length > 900;
}

export function MessageCard({ message, variant, nowMs, onOpenReader }: MessageCardProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const long = isContentLong(message.content, variant);
  const isCollapsed = long && !expanded;

  const handleCopy = async () => {
    if (await copyTextToClipboard(message.content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleDownload = () => {
    downloadMessageAsFile(message.content, message.source_filename, message.format, message.id);
  };

  const edited =
    message.updated_at &&
    Math.abs(new Date(message.updated_at).getTime() - new Date(message.created_at).getTime()) > 2000;

  return (
    <article
      className={`card ${
        variant === 'spotlight'
          ? `spotlight-card ${message.is_pinned ? 'pinned' : ''}`
          : 'feed-card'
      }`}
    >
      <div className="card-header">
        <div className="card-title-wrap">
          <div className="badge-row">
            {variant === 'spotlight' && (
              <span className={`badge ${message.is_pinned ? 'badge-pin' : 'badge-accent'}`}>
                {message.is_pinned ? <Pin size={11} /> : <Sparkles size={11} />}
                <span>{message.is_pinned ? 'Pinned Notice' : 'Latest Share'}</span>
              </span>
            )}
            {variant === 'feed' && message.is_pinned && (
              <span className="badge badge-pin">
                <Pin size={11} />
                <span>Pinned</span>
              </span>
            )}

            {message.is_admin_post ? (
              <span className="badge badge-accent">
                <ShieldCheck size={11} />
                <span>Admin</span>
              </span>
            ) : (
              <span className="badge">
                <User size={11} />
                <span>{message.author_name || 'Member'}</span>
              </span>
            )}

            <span className="badge">
              {message.format === 'code' ? <FileCode2 size={11} /> : <FileText size={11} />}
              <span>{FORMAT_LABELS[message.format]}</span>
            </span>

            {message.source_filename && (
              <span className="badge badge-mono" title={`Uploaded from ${message.source_filename}`}>
                {message.source_filename}
              </span>
            )}

            <span className="timestamp" title={formatExactTime(message.created_at)}>
              {formatRelativeTime(message.created_at, nowMs)}
              {edited ? ' · edited' : ''}
            </span>
          </div>

          {message.title && <h2 className="message-title">{message.title}</h2>}
        </div>

        <div className="card-actions">
          <button type="button" className="btn btn-sm" onClick={() => void handleCopy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDownload}
            title="Download as file"
          >
            <Download size={13} />
            <span>Save</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => onOpenReader(message)}
            title="Open distraction-free reader"
          >
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      <div className="card-body">
        <div className={`collapsible-body ${isCollapsed ? 'collapsed' : ''}`}>
          <MessageBody
            content={message.content}
            format={message.format}
            sourceFilename={message.source_filename}
          />
          {isCollapsed && <div className="collapsible-fade" />}
        </div>

        {long && (
          <div className="expand-bar">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>{expanded ? 'Collapse' : 'Show full text'}</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
