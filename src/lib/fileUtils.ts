import type { MessageFormat } from '../types';

export const MAX_TEXT_LENGTH = 200_000;
export const MAX_FILE_BYTES = 512 * 1024; // 512 KB raw text cap before 200k char validation
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB image cap matching Storage bucket limit
export const ACCEPTED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

export function isImageFile(file: File): boolean {
  if (ACCEPTED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase())) return true;
  const ext = getExtension(file.name);
  return ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
}

export function validateImageFile(file: File): void {
  const ext = getExtension(file.name);
  const validExt = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  const validMime = ACCEPTED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase());
  if (!validMime && !validExt) {
    throw new Error('Only PNG, JPG, WEBP, and GIF images are supported.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `Image is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 5 MB.`,
    );
  }
}

export const ACCEPTED_TEXT_EXTENSIONS = [
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.csv',
  '.tsv',
  '.log',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.sql',
  '.sh',
  '.bash',
  '.ps1',
  '.env',
  '.ini',
  '.toml',
  '.conf',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.rb',
  '.php',
];

const CODE_EXTENSION_TO_LANG: Record<string, string> = {
  json: 'json',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  ps1: 'powershell',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  hpp: 'cpp',
  rb: 'ruby',
  php: 'php',
  toml: 'ini',
  ini: 'ini',
  conf: 'ini',
  env: 'bash',
  csv: 'plaintext',
  tsv: 'plaintext',
  log: 'plaintext',
  txt: 'plaintext',
  md: 'markdown',
  markdown: 'markdown',
};

export function getExtension(filename: string | null | undefined): string {
  if (!filename) return '';
  const base = filename.trim().split(/[/\\]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) {
    // Handle dotfiles like .env or Dockerfile
    if (base.startsWith('.') && base.length > 1) {
      return base.slice(1).toLowerCase();
    }
    return '';
  }
  return base.slice(dotIdx + 1).toLowerCase();
}

export function inferFormatFromFilename(filename: string): MessageFormat {
  const ext = getExtension(filename);
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'txt' || ext === 'log' || ext === 'csv' || ext === 'tsv' || ext === '') {
    return 'plain';
  }
  return 'code';
}

export function inferLanguageFromFilename(filename: string | null | undefined): string | undefined {
  const ext = getExtension(filename);
  return ext ? CODE_EXTENSION_TO_LANG[ext] : undefined;
}

export function titleFromFilename(filename: string): string {
  const base = filename.trim().split(/[/\\]/).pop() ?? filename;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return stem.replace(/[_-]+/g, ' ').trim().slice(0, 200);
}

export async function readTextFileSafely(file: File): Promise<{
  text: string;
  filename: string;
  suggestedFormat: MessageFormat;
}> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(
      `File is too large (${Math.round(file.size / 1024)} KB). Maximum file size is ${Math.round(MAX_FILE_BYTES / 1024)} KB.`,
    );
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Reject likely binary files containing NUL bytes
  const sampleLimit = Math.min(bytes.length, 8192);
  for (let i = 0; i < sampleLimit; i += 1) {
    if (bytes[i] === 0) {
      throw new Error(`"${file.name}" looks like a binary file. Please upload a plain text, Markdown, or code file.`);
    }
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const text = decoder.decode(bytes);

  if (!text.trim()) {
    throw new Error(`"${file.name}" is empty.`);
  }

  if (text.length > MAX_TEXT_LENGTH) {
    throw new Error(
      `"${file.name}" has ${text.length.toLocaleString()} characters, exceeding the ${MAX_TEXT_LENGTH.toLocaleString()} character limit.`,
    );
  }

  return {
    text,
    filename: file.name,
    suggestedFormat: inferFormatFromFilename(file.name),
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea selection copy below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadMessageAsFile(
  content: string,
  filename: string | null,
  format: MessageFormat,
  id: number,
): void {
  const fallbackExt = format === 'markdown' ? 'md' : 'txt';
  const safeName = (filename?.trim() || `message-${id}.${fallbackExt}`).replace(/[/\\?%*:|"<>]/g, '-');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
