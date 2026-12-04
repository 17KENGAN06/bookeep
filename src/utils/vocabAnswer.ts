/** Lenient answer checking for the typing games. */

export function normalizeAnswer(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = next;
  }
  return prev[b.length];
}

/** A definition like "дом, жилище; здание" accepts any of its parts. */
export function answerVariants(expected: string) {
  const whole = normalizeAnswer(expected);
  const parts = expected
    .split(/[,;/|]/)
    .map((part) => normalizeAnswer(part.replace(/\(.*?\)/g, '')))
    .filter(Boolean);
  return Array.from(new Set([whole, ...parts]));
}

export type Verdict = 'correct' | 'close' | 'wrong';

/** "close" = one or two typos away: counted as right, with the correct spelling shown. */
export function checkAnswer(given: string, expected: string): Verdict {
  const answer = normalizeAnswer(given);
  if (!answer) return 'wrong';
  const variants = answerVariants(expected);
  if (variants.includes(answer)) return 'correct';
  // "to run" ~ "run"
  const bare = (value: string) => value.replace(/^(to|a|an|the) /, '');
  if (variants.some((variant) => bare(variant) === bare(answer))) return 'correct';
  for (const variant of variants) {
    const allowed = variant.length >= 9 ? 2 : variant.length >= 4 ? 1 : 0;
    if (allowed && levenshtein(answer, variant) <= allowed) return 'close';
  }
  return 'wrong';
}
