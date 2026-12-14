import { containsAbusiveLanguage } from './profanityFilter';

const CHAT_USER_COOKIE = 'classcode_chat_user';
const CHAT_USER_SESSION_KEY = 'classcode_chat_nickname';
const CHAT_USER_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function readCookieValue(name: string): string {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function writeCookieValue(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined') return;
  const secure =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

function isValidChatUser(candidate: string): boolean {
  const clean = candidate.trim();
  return clean.length >= 2 && clean.length <= 32 && !containsAbusiveLanguage(clean);
}

/** Remembered chat user resolved from sessionStorage or browser cookie. */
export function getRememberedChatUser(): string {
  if (typeof window === 'undefined') return '';

  // Drop old localStorage key so chat identity is driven cleanly by session + cookie
  window.localStorage.removeItem('classcode_chat_nickname');

  const fromSession = window.sessionStorage.getItem(CHAT_USER_SESSION_KEY)?.trim() ?? '';
  if (isValidChatUser(fromSession)) {
    if (readCookieValue(CHAT_USER_COOKIE) !== fromSession) {
      writeCookieValue(CHAT_USER_COOKIE, fromSession, CHAT_USER_COOKIE_MAX_AGE_SECONDS);
    }
    return fromSession;
  }

  const fromCookie = readCookieValue(CHAT_USER_COOKIE).trim();
  if (isValidChatUser(fromCookie)) {
    window.sessionStorage.setItem(CHAT_USER_SESSION_KEY, fromCookie);
    return fromCookie;
  }

  return '';
}

export function saveRememberedChatUser(nickname: string): string {
  const clean = nickname.trim();
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(CHAT_USER_SESSION_KEY, clean);
    window.localStorage.removeItem('classcode_chat_nickname');
  }
  writeCookieValue(CHAT_USER_COOKIE, clean, CHAT_USER_COOKIE_MAX_AGE_SECONDS);
  return clean;
}
