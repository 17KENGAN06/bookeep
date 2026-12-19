export type DiffPart = { type: 'same' | 'removed' | 'added'; text: string };

/** Splits into words and the spaces/punctuation between them, keeping everything. */
function tokens(value: string) {
  return value.match(/[\p{L}\p{N}'’-]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];
}

function same(a: string, b: string) {
  return a === b || (/^\s+$/.test(a) && /^\s+$/.test(b));
}

/**
 * Word-level diff (longest common subsequence) between what the learner wrote and the fix.
 * Neighbouring parts of the same type are merged so a changed phrase reads as one block.
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  // Long messages: fall back to "all removed, all added" rather than a big table.
  if (a.length * b.length > 250_000) {
    return [
      { type: 'removed', text: before },
      { type: 'added', text: after },
    ];
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] = same(a[i], b[j])
        ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  const push = (type: DiffPart['type'], text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text += text;
    else parts.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      push('same', b[j]);
      i += 1;
      j += 1;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      push('removed', a[i]);
      i += 1;
    } else {
      push('added', b[j]);
      j += 1;
    }
  }
  while (i < a.length) push('removed', a[i++]);
  while (j < b.length) push('added', b[j++]);

  return parts;
}
