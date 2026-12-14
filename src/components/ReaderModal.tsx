import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Pin, X } from 'lucide-react';
import { copyTextToClipboard, downloadMessageAsFile } from '../lib/fileUtils';
import { formatExactTime } from '../lib/formatTime';
import type { MessageRow } from '../types';
import { MessageBody } from './MessageBody';

interface ReaderModalProps {
  message: MessageRow | null;
  onClose: () => void;
}

export function ReaderModal({ message, onClose }: ReaderModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!message) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [message, onClose]);

  if (!message) return null;

  const hasText = message.content.trim().length > 0;

  const handleCopy = async () => {
    if (!hasText) return;
    if (await copyTextToClipboard(message.content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={message.title || 'Message reader'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="card-header">
          <div className="card-title-wrap">
            <div className="badge-row">
              {message.is_pinned && (
                <span className="badge badge-pin">
                  <Pin size={11} /> Pinned
                </span>
              )}
              {message.source_filename && (
                <span className="badge badge-mono">{message.source_filename}</span>
              )}
              <span className="timestamp">{formatExactTime(message.created_at)}</span>
            </div>
            <h2 className="message-title">{message.title || 'ShareClassCode Post'}</h2>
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
                  onClick={() =>
                    downloadMessageAsFile(
                      message.content,
                      message.source_filename,
                      message.format,
                      message.id,
                    )
                  }
                >
                  <Download size={13} />
                  <span>Save</span>
                </button>
              </>
            )}
            {message.image_url && (
              <a
                href={message.image_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                <ExternalLink size={13} />
                <span>Original Pic</span>
              </a>
            )}
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              onClick={onClose}
              aria-label="Close reader"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {message.image_url && (
            <div className="post-image-frame">
              <img
                src={message.image_url}
                alt={message.title || 'Shared picture'}
                className="post-image-img modal-image-img"
              />
            </div>
          )}

          {hasText && (
            <MessageBody
              content={message.content}
              format={message.format}
              sourceFilename={message.source_filename}
            />
          )}
        </div>
      </div>
    </div>
  );
}
