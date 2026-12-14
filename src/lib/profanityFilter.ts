const WORD_BOUNDARY_ABUSE =
  /\b(f+[\W_]*[u*]+[\W_]*c+[\W_]*k+|s+[\W_]*h+[\W_]*[i*]+[\W_]*t+|b+[\W_]*[i*]+[\W_]*t+[\W_]*c+[\W_]*h+|c+[\W_]*[u*]+[\W_]*n+[\W_]*t+|a+[\W_]*s+[\W_]*s+[\W_]*h+[\W_]*o+[\W_]*l+[\W_]*e+|a+[\W_]*s+[\W_]*s+|d+[\W_]*i+[\W_]*c+[\W_]*k+|c+[\W_]*o+[\W_]*c+[\W_]*k+|p+[\W_]*u+[\W_]*s+[\W_]*s+[\W_]*y+|w+[\W_]*h+[\W_]*o+[\W_]*r+[\W_]*e+|s+[\W_]*l+[\W_]*u+[\W_]*t+|b+[\W_]*a+[\W_]*s+[\W_]*t+[\W_]*a+[\W_]*r+[\W_]*d+|f+[\W_]*a+[\W_]*g+(?:g+[\W_]*o+[\W_]*t+)?|n+[\W_]*i+[\W_]*g+(?:g+[\W_]*[ea]+)+|r+[\W_]*e+[\W_]*t+[\W_]*a+[\W_]*r+[\W_]*d+|w+[\W_]*a+[\W_]*n+[\W_]*k+[\W_]*e+[\W_]*r+|t+[\W_]*w+[\W_]*a+[\W_]*t+|m+[\W_]*o+[\W_]*t+[\W_]*h+[\W_]*e+[\W_]*r+[\W_]*f+[\W_]*[u*]+[\W_]*c+[\W_]*k+|c+[\W_]*h+[\W_]*u+[\W_]*t+[\W_]*i+[\W_]*y+[\W_]*a+|m+[\W_]*a+[\W_]*d+[\W_]*a+[\W_]*r+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*h+[\W_]*e+[\W_]*n+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*e+[\W_]*h+[\W_]*e+[\W_]*n+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*h+[\W_]*o+[\W_]*s+[\W_]*d+[\W_]*i+[\W_]*k+[\W_]*e+|g+[\W_]*a+[\W_]*n+[\W_]*d+[\W_]*u+|h+[\W_]*a+[\W_]*r+[\W_]*a+[\W_]*m+[\W_]*i+|k+[\W_]*a+[\W_]*m+[\W_]*i+[\W_]*n+[\W_]*a+|r+[\W_]*a+[\W_]*n+[\W_]*d+[\W_]*i+|l+[\W_]*a+[\W_]*[uv]+[\W_]*d+[\W_]*a+)\b/i;

const COMPACT_SEVERE_ABUSE =
  /(fuck|bitch|asshole|motherfucker|dickhead|shithead|bullshit|dumbass|jackass|faggot|nigger|madarchod|bhenchod|behenchod|chutiya|bhosdike)/i;

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

function normalizeForModeration(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[013457@$!]/g, (ch) => LEET_MAP[ch] ?? ch);
}

export function containsAbusiveLanguage(text: string): boolean {
  if (!text) return false;
  const leet = normalizeForModeration(text);

  if (WORD_BOUNDARY_ABUSE.test(leet)) {
    return true;
  }

  const compact = leet
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1');

  return COMPACT_SEVERE_ABUSE.test(compact);
}
