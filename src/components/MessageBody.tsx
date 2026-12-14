import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyTextToClipboard, inferLanguageFromFilename } from '../lib/fileUtils';
import { hljs } from '../lib/hljs';
import { highlightCodeToSafeHtml, renderMarkdownToSafeHtml } from '../lib/renderContent';
import type { MessageFormat } from '../types';

interface MessageBodyProps {
  content: string;
  format: MessageFormat;
  sourceFilename?: string | null;
}

export function MessageBody({ content, format, sourceFilename }: MessageBodyProps) {
  const markdownRef = useRef<HTMLDivElement | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const markdownHtml = useMemo(() => {
    if (format !== 'markdown') return '';
    return renderMarkdownToSafeHtml(content);
  }, [content, format]);

  const highlightedCode = useMemo(() => {
    if (format !== 'code') return null;
    const preferredLang = inferLanguageFromFilename(sourceFilename);
    return highlightCodeToSafeHtml(content, preferredLang);
  }, [content, format, sourceFilename]);

  useEffect(() => {
    if (format !== 'markdown' || !markdownRef.current) return;

    const preElements = markdownRef.current.querySelectorAll('pre');
    preElements.forEach((pre) => {
      const codeEl = pre.querySelector('code');
      if (!codeEl) return;

      if (!codeEl.dataset.highlighted) {
        hljs.highlightElement(codeEl);
      }

      if (pre.parentElement?.classList.contains('code-block-shell')) {
        return;
      }

      const langClass = Array.from(codeEl.classList).find((cls) => cls.startsWith('language-'));
      const langLabel = langClass ? langClass.replace('language-', '') : 'code';

      const shell = document.createElement('div');
      shell.className = 'code-block-shell';

      const bar = document.createElement('div');
      bar.className = 'code-block-bar';

      const langSpan = document.createElement('span');
      langSpan.textContent = langLabel;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        const text = codeEl.textContent ?? '';
        void copyTextToClipboard(text).then((ok) => {
          if (!ok) return;
          copyBtn.textContent = 'Copied!';
          window.setTimeout(() => {
            copyBtn.textContent = 'Copy';
          }, 1500);
        });
      });

      bar.appendChild(langSpan);
      bar.appendChild(copyBtn);

      pre.parentNode?.insertBefore(shell, pre);
      shell.appendChild(bar);
      shell.appendChild(pre);
    });
  }, [format, markdownHtml]);

  if (format === 'plain') {
    return (
      <div className="plain-block-shell">
        <pre className="plain-text-view">{content}</pre>
      </div>
    );
  }

  if (format === 'code' && highlightedCode) {
    const handleCopyCode = async () => {
      if (await copyTextToClipboard(content)) {
        setCodeCopied(true);
        window.setTimeout(() => setCodeCopied(false), 1600);
      }
    };

    return (
      <div className="code-block-shell">
        <div className="code-block-bar">
          <span>{sourceFilename || highlightedCode.language}</span>
          <button type="button" className="code-copy-btn" onClick={() => void handleCopyCode()}>
            {codeCopied ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Check size={11} /> Copied
              </span>
            ) : (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Copy size={11} /> Copy
              </span>
            )}
          </button>
        </div>
        <pre>
          <code
            className="hljs"
            dangerouslySetInnerHTML={{ __html: highlightedCode.html }}
          />
        </pre>
      </div>
    );
  }

  return (
    <div
      ref={markdownRef}
      className="markdown-body"
      dangerouslySetInnerHTML={{ __html: markdownHtml }}
    />
  );
}
