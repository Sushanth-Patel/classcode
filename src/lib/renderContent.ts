import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { hljs } from './hljs';

const markdownEngine = new Marked({
  gfm: true,
  breaks: true,
});

let hookRegistered = false;

function ensurePurifyHook(): void {
  if (hookRegistered || typeof window === 'undefined') return;
  hookRegistered = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? '';
      if (/^https?:\/\//i.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
  });
}

export function renderMarkdownToSafeHtml(markdown: string): string {
  ensurePurifyHook();
  const rawHtml = markdownEngine.parse(markdown, { async: false });
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
  });
}

export function highlightCodeToSafeHtml(
  code: string,
  preferredLanguage?: string,
): { html: string; language: string } {
  let raw = '';
  let language = preferredLanguage ?? 'text';

  try {
    if (preferredLanguage && hljs.getLanguage(preferredLanguage)) {
      const res = hljs.highlight(code, { language: preferredLanguage, ignoreIllegals: true });
      raw = res.value;
      language = preferredLanguage;
    } else {
      const res = hljs.highlightAuto(code);
      raw = res.value;
      language = res.language ?? 'text';
    }
  } catch {
    raw = code
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  const safeHtml = DOMPurify.sanitize(raw, {
    ALLOWED_TAGS: ['span'],
    ALLOWED_ATTR: ['class'],
  });

  return { html: safeHtml, language };
}
