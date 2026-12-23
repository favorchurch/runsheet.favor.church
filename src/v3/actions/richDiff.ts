/**
 * Word level differences over rich text (issue 323, design C2). Values are read into tokens (words,
 * single punctuation marks) that keep their formatting and block (paragraph or list item), compared
 * by text only, so a formatting-only change is not a difference. Nothing here builds HTML: the view
 * renders tokens as React elements, so stored markup is never injected.
 */

export type FmtTag = 'strong' | 'em' | 'u' | 's' | 'mark' | 'span' | 'code';

export interface Fmt {
  tag: FmtTag;
  /** Text colour (span) or highlight colour (mark), only when it is a plain CSS colour. */
  color?: string;
}

export interface Tok {
  t: string;
  /** White space came before this token. */
  sp: boolean;
  f: Fmt[];
  /** Paragraph or list item it sits in. */
  blk: number;
  li: 'ul' | 'ol' | null;
}

export type Op = { op: 'same'; k: Tok; r: Tok } | { op: 'del'; k: Tok } | { op: 'ins'; k: Tok };

export interface TokDiff {
  ops: Op[];
  changed: boolean;
  hasList: boolean;
}

export interface Run {
  kind: 'same' | 'del' | 'ins';
  toks: Tok[];
  /** A space before the run. */
  lead: boolean;
  /** An added run straight after a removed one: an arrow goes between them. */
  arrow: boolean;
}

export interface Block {
  li: 'ul' | 'ol' | null;
  runs: Run[];
}

const WORD = /\s+|[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}]/gu;
const BLOCK_TAGS = new Set(['p', 'li', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre']);
const FORMAT_TAGS: Record<string, FmtTag> = { strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 's', strike: 's', del: 's', mark: 'mark', span: 'span', code: 'code' };
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([\d\s.,%]+\)|[a-z]{3,20})$/i;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (whole, name: string) => {
    const lower = name.toLowerCase();
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : lower.startsWith('#') ? Number(lower.slice(1)) : -1;
    if (code >= 0) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    return ENTITIES[lower] ?? whole;
  });
}

function colorOf(tag: string, attrs: string): string | undefined {
  const style = attrs.match(/style\s*=\s*("([^"]*)"|'([^']*)')/i);
  const css = style ? (style[2] ?? style[3] ?? '') : '';
  const prop = tag === 'mark' ? /background(?:-color)?\s*:\s*([^;]+)/i : /(?:^|;)\s*color\s*:\s*([^;]+)/i;
  let value = css.match(prop)?.[1]?.trim();
  if (!value && tag === 'mark') value = attrs.match(/data-color\s*=\s*("([^"]*)"|'([^']*)')/i)?.[2]?.trim();
  return value && SAFE_COLOR.test(value) ? value : undefined;
}

interface ReadState {
  sp: boolean;
  any: boolean;
  blk: number;
}

function pushWords(out: Tok[], text: string, state: ReadState, f: Fmt[], li: Tok['li']) {
  for (const word of text.match(WORD) ?? []) {
    if (/^\s+$/.test(word)) {
      state.sp = true;
      continue;
    }
    out.push({ t: word, sp: state.sp, f, blk: state.blk, li });
    state.sp = false;
    state.any = true;
  }
}

/** Plain text (a title, a duration, names) as tokens in one block. */
export function textTokens(text: string): Tok[] {
  const out: Tok[] = [];
  pushWords(out, text, { sp: false, any: false, blk: 0 }, [], null);
  return out;
}

/** Rich text HTML (the shared Tiptap schema) as tokens; unknown tags keep only their text. */
export function richTokens(html: string): Tok[] {
  const out: Tok[] = [];
  const state: ReadState = { sp: false, any: false, blk: 0 };
  const formats: Array<{ name: string; fmt: Fmt | null }> = [];
  const lists: Array<'ul' | 'ol'> = [];
  let inItem = 0;
  const breakBlock = () => {
    if (state.any) state.blk += 1;
    state.any = false;
    state.sp = false;
  };
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+|<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html || ''))) {
    if (m[3] !== undefined) {
      const fmts = formats.map((entry) => entry.fmt).filter((fmt): fmt is Fmt => fmt !== null);
      pushWords(out, decode(m[3]), state, fmts, inItem > 0 ? (lists[lists.length - 1] ?? 'ul') : null);
      continue;
    }
    if (!m[1]) continue;
    const name = m[1].toLowerCase();
    const closing = m[0].startsWith('</');
    const selfClosing = /\/\s*>$/.test(m[0]);
    if (name === 'br') {
      breakBlock();
      continue;
    }
    if (name === 'ul' || name === 'ol') {
      breakBlock();
      if (closing) lists.pop();
      else lists.push(name);
      continue;
    }
    if (BLOCK_TAGS.has(name)) {
      breakBlock();
      if (name === 'li') inItem = Math.max(0, inItem + (closing ? -1 : 1));
      continue;
    }
    const tag = FORMAT_TAGS[name];
    if (closing) {
      for (let i = formats.length - 1; i >= 0; i -= 1) {
        if (formats[i].name === name) {
          formats.splice(i, 1);
          break;
        }
      }
    } else if (!selfClosing) {
      let fmt: Fmt | null = null;
      if (tag === 'mark' || tag === 'span') {
        const color = colorOf(name, m[2]);
        fmt = color || tag === 'mark' ? { tag, ...(color ? { color } : {}) } : null;
      } else if (tag) fmt = { tag };
      formats.push({ name, fmt });
    }
  }
  return out;
}

/** The plain words of tokens, for grouping and signatures. */
export function tokText(toks: readonly Tok[]): string {
  return toks.map((k) => k.t).join(' ');
}

/** Past this many table cells two values read as replaced whole. */
const MAX_CELLS = 400_000;

/** Longest common subsequence over token text: words only in the first are "del", only in the second "ins". */
export function diffTokens(a: readonly Tok[], b: readonly Tok[]): TokDiff {
  const n = a.length;
  const m = b.length;
  const hasList = a.some((k) => k.li) || b.some((k) => k.li);
  const ops: Op[] = [];
  if (n * m > MAX_CELLS) {
    const same = n === m && a.every((k, i) => k.t === b[i].t);
    if (same) return { ops: b.map((k, i): Op => ({ op: 'same', k, r: a[i] })), changed: false, hasList };
    return { ops: [...a.map((k): Op => ({ op: 'del', k })), ...b.map((k): Op => ({ op: 'ins', k }))], changed: true, hasList };
  }
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) L[i][j] = a[i].t === b[j].t ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  let dels: Tok[] = [];
  let inss: Tok[] = [];
  const flush = () => {
    for (const k of dels) ops.push({ op: 'del', k });
    for (const k of inss) ops.push({ op: 'ins', k });
    dels = [];
    inss = [];
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].t === b[j].t) {
      flush();
      ops.push({ op: 'same', k: b[j], r: a[i] });
      i += 1;
      j += 1;
    } else if (i < n && (j === m || L[i + 1][j] >= L[i][j + 1])) {
      dels.push(a[i]);
      i += 1;
    } else {
      inss.push(b[j]);
      j += 1;
    }
  }
  flush();
  return { ops, changed: ops.some((o) => o.op !== 'same'), hasList };
}

/** An unchanged value in the same shape as a difference, so one renderer draws both. */
export function sameTokens(toks: readonly Tok[]): TokDiff {
  return { ops: toks.map((k): Op => ({ op: 'same', k, r: k })), changed: false, hasList: toks.some((k) => k.li) };
}

interface DraftBlock {
  li: Tok['li'];
  items: Op[];
  /** Where the block reads: the other service's block index; a wholly removed block sits after the block before it. */
  order: number;
}

/**
 * Groups a difference into blocks of runs, in the other service's block order. A removed word sits in
 * the block of the other service its old block carried on into; a whole removed paragraph or list
 * item keeps its own block after the block before it, so it reads as its own struck bullet.
 */
export function diffBlocks(d: TokDiff): Block[] {
  const map = new Map<number, number>();
  for (const o of d.ops) if (o.op === 'same' && !map.has(o.r.blk)) map.set(o.r.blk, o.k.blk);
  const byId = new Map<string, DraftBlock>();
  const blocks: DraftBlock[] = [];
  const block = (id: string, li: Tok['li'], order: number): DraftBlock => {
    const found = byId.get(id);
    if (found) return found;
    const next: DraftBlock = { li, items: [], order };
    blocks.push(next);
    byId.set(id, next);
    return next;
  };
  let lastNew = -1;
  let removed = 0;
  for (const o of d.ops) {
    if (o.op === 'del') {
      const mapped = map.get(o.k.blk);
      if (mapped === undefined) {
        removed += 1;
        block('r' + o.k.blk, o.k.li, lastNew + 0.5 + removed / 1e6).items.push(o);
      } else block('o' + mapped, o.k.li, mapped).items.push(o);
    } else {
      lastNew = o.k.blk;
      block('o' + o.k.blk, o.k.li, o.k.blk).items.push(o);
    }
  }
  blocks.sort((x, y) => x.order - y.order);
  return blocks.map((b) => {
    const runs: Run[] = [];
    let i = 0;
    while (i < b.items.length) {
      const kind = b.items[i].op;
      const toks: Tok[] = [];
      while (i < b.items.length && b.items[i].op === kind) {
        toks.push(b.items[i].k);
        i += 1;
      }
      const previous = runs[runs.length - 1];
      const arrow = kind === 'ins' && previous?.kind === 'del';
      runs.push({ kind, toks, lead: Boolean(toks[0].sp && previous) && !arrow, arrow });
    }
    return { li: b.li, runs };
  });
}

/** Word tokens of a title for matching: letters and digits only, lower case. */
export function titleWords(title: string): string[] {
  return (title.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).map((w) => w.replace(/’/g, "'"));
}

/**
 * How alike two titles are, 0 to 1: the characters of the words they share in order, over the
 * characters of both, so a changed key (B to Bb) keeps a long title alike.
 */
export function titleSimilarity(a: readonly string[], b: readonly string[]): number {
  const total = a.join('').length + b.join('').length;
  if (total === 0) return 1;
  const L: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + a[i].length : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  return (2 * L[0][0]) / total;
}
