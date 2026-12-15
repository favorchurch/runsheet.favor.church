export type DiffPartKind = 'same' | 'del' | 'ins';

export interface DiffPart {
  kind: DiffPartKind;
  text: string;
}

/** Words and the white space between them, so joining the parts gives the text back. */
function tokens(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * A word level difference from `before` to `after`: words only in before are "del", only in after
 * are "ins". Runs of the same kind are merged. Longest common subsequence over words; texts here are
 * a sentence or a few paragraphs, so the quadratic table is small.
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (kind: DiffPartKind, text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('same', a[i]);
      i += 1;
      j += 1;
    } else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) {
      push('del', a[i]);
      i += 1;
    } else {
      push('ins', b[j]);
      j += 1;
    }
  }
  return groupChanges(parts);
}

/** Within each stretch between unchanged words, everything removed comes first, then everything added. */
function groupChanges(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    if (removed) out.push({ kind: 'del', text: removed });
    if (added) out.push({ kind: 'ins', text: added });
    removed = '';
    added = '';
  };
  for (const part of parts) {
    if (part.kind === 'del') removed += part.text;
    else if (part.kind === 'ins') added += part.text;
    else {
      flush();
      out.push(part);
    }
  }
  flush();
  return out;
}
