import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Pin,
  ShieldCheck,
  Sparkles,
  Trash2,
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
  isAdmin?: boolean;
  onOpenReader: (message: MessageRow) => void;
  onDelete?: (id: number, imagePath?: string | null) => Promise<void>;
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

export function MessageCard({
  message,
  variant,
  nowMs,
  isAdmin = false,
  onOpenReader,
  onDelete,
}: MessageCardProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hasText = message.content.trim().length > 0;
  const long = hasText && isContentLong(message.content, variant);
  const isCollapsed = long && !expanded;

  const handleCopy = async () => {
    if (!hasText) return;
    if (await copyTextToClipboard(message.content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleDownload = () => {
    downloadMessageAsFile(message.content, message.source_filename, message.format, message.id);
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(message.id, message.image_path);
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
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
                <span>{message.author_name || 'Sushanth Patel'}</span>
              </span>
            ) : (
              <span className="badge">
                <User size={11} />
                <span>{message.author_name || 'Member'}</span>
              </span>
            )}

            {hasText && (
              <span className="badge">
                {message.format === 'code' ? <FileCode2 size={11} /> : <FileText size={11} />}
                <span>{FORMAT_LABELS[message.format]}</span>
              </span>
            )}

            {message.image_url && (
              <span className="badge">
                <ImageIcon size={11} />
                <span>Image</span>
              </span>
            )}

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
          {hasText && (
            <>
              <button type="button" className="btn btn-sm" onClick={() => void handleCopy()}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={handleDownload}
                title="Download text as file"
              >
                <Download size={13} />
                <span>Save</span>
              </button>
            </>
          )}

          {message.image_url && !hasText && (
            <a
              href={message.image_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
            >
              <Download size={13} />
              <span>Open Pic</span>
            </a>
          )}

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => onOpenReader(message)}
            title="Open distraction-free view"
          >
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      <div className="card-body">
        {message.image_url && (
          <div className="post-image-frame">
            <button
              type="button"
              className="post-image-btn"
              onClick={() => onOpenReader(message)}
              title="Click to enlarge image"
            >
              <img
                src={message.image_url}
                alt={message.title || 'Shared picture'}
                className="post-image-img"
                loading="lazy"
              />
            </button>
          </div>
        )}

        {hasText && (
          <div className={`collapsible-body ${isCollapsed ? 'collapsed' : ''}`}>
            <MessageBody
              content={message.content}
              format={message.format}
              sourceFilename={message.source_filename}
            />
            {isCollapsed && <div className="collapsible-fade" />}
          </div>
        )}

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

        {isAdmin && onDelete && (
          <div className="card-footer-delete">
            {confirmingDelete ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                >
                  <Trash2 size={13} />
                  <span>{deleting ? 'Deleting...' : 'Confirm'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-icon-sm btn-ghost"
                onClick={() => setConfirmingDelete(true)}
                aria-label="Delete post"
                title="Delete post (Admin only)"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
