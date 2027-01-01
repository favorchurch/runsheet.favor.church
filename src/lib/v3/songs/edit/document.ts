/**
 * A song's Content as lines, and what each part of it is. Read the way `parseRockSongContent` reads it, so
 * that the form shows what the song page shows. A line keeps its own ending, so what is not edited stays
 * byte for byte.
 */
import { findYouTubeVideo, isSheetHeading, isSheetLink, isVideoHeading, MARKDOWN_LINK, readMetaLine } from '@/lib/songParser';
import { safeHref } from '@/lib/safeHref';

export interface Line {
  text: string;
  eol: string;
}

export interface Fact {
  index: number;
  label: string;
  value: string;
}

/** A heading with what is under it, or text with no heading. Lines [start, end). */
export interface Block {
  /** `other` has no heading and no words: a divider or bare links. */
  kind: 'lyrics' | 'video' | 'sheets' | 'other';
  heading: number | null;
  title: string;
  start: number;
  /** After the last line with words. What follows, to `end`, is blank lines and dividers. */
  wordsEnd: number;
  end: number;
  words: string;
}

export interface SongDocument {
  lines: Line[];
  facts: Fact[];
  hasDivider: boolean;
  /** Where the facts end and the lyrics, video and files begin. */
  bodyStart: number;
  blocks: Block[];
}

const WEB_ADDRESS = /https?:\/\/[^\s<>'"\])]+/;

export const newLine = (text: string): Line => ({ text, eol: '' });
export const isBlank = (line: Line) => !line.text.trim();
export const isDivider = (line: Line) => line.text.trim() === '---';

/** Whether a text says something besides links. */
export function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text.replace(MARKDOWN_LINK, '').replace(/https?:\/\/\S+/g, ''));
}

export function splitLines(content: string): Line[] {
  return (content.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((raw) => {
    const eol = /\r?\n$/.exec(raw)?.[0] ?? '';
    return { text: raw.slice(0, raw.length - eol.length), eol };
  });
}

export function analyze(lines: Line[]): SongDocument {
  const divider = lines.findIndex(isDivider);
  const factAt = lines.map((line, i) => (divider < 0 || i < divider ? readMetaLine(line.text) : null));
  const isWords = (i: number) => !isBlank(lines[i]) && !isDivider(lines[i]) && !factAt[i];
  const first = lines.findIndex((_, i) => isWords(i));
  const isHeading = (i: number) =>
    !factAt[i] && (/^##(\s|$)/.test(lines[i].text) || (i === first && lines[i].text.trim().startsWith('##')));
  const titleOf = (i: number) => lines[i].text.replace(/^\s*##/, '').trim();

  const facts = factAt.flatMap((fact, index) => (fact ? [{ index, ...fact }] : []));
  const headings = lines.map((_, i) => i).filter(isHeading);
  const heading = headings[0] ?? lines.length;
  const closesFacts = divider >= 0 && divider < heading;
  const lastFact = facts.filter((fact) => fact.index < (closesFacts ? divider : heading)).at(-1)?.index ?? -1;

  let bodyStart = lastFact + 1;
  if (closesFacts) {
    const next = lines.findIndex((_, i) => i > divider && (isHeading(i) || isWords(i)));
    const lyricsFollow = next >= 0 && !(isHeading(next) && (isSheetHeading(titleOf(next)) || isVideoHeading(titleOf(next))));
    // With a single divider between the lyrics and the video, the words before it are the lyrics.
    const lyricsBefore = lines.slice(lastFact + 1, divider).some((_, i) => isWords(lastFact + 1 + i));
    if (lyricsFollow || !lyricsBefore) bodyStart = divider + 1;
  }

  const starts = bodyStart < lines.length ? [bodyStart, ...headings.filter((i) => i > bodyStart)] : [];
  const blocks = starts.map((start, n): Block => {
    const end = starts[n + 1] ?? lines.length;
    const head = isHeading(start) ? start : null;
    const title = head === null ? '' : titleOf(head);
    const inside = lines.map((_, i) => i).slice(head === null ? start : start + 1, end);
    const words = inside.filter((i) => !factAt[i] && !isDivider(lines[i])).map((i) => lines[i].text).join('\n').trim();
    const wordsEnd = (inside.filter(isWords).at(-1) ?? (head ?? start - 1)) + 1;
    let kind: Block['kind'] = 'lyrics';
    if (head === null) kind = hasWords(words) ? 'lyrics' : 'other';
    else if (isSheetHeading(title)) kind = 'sheets';
    else if (isVideoHeading(title) && (WEB_ADDRESS.test(words) || !hasWords(words))) kind = 'video';
    return { kind, heading: head, title, start, wordsEnd, end, words };
  });

  return { lines, facts, hasDivider: divider >= 0, bodyStart, blocks };
}

/** The fact line that counts for a detail: of the first label with a value, its last line. */
export function effectiveFact(doc: SongDocument, labels: readonly string[]): Fact | undefined {
  for (const label of labels) {
    const last = doc.facts.filter((fact) => fact.label === label).at(-1);
    if (last?.value) return last;
  }
  return undefined;
}

/** The line of the video section that holds the address, and the address. */
export function videoLine(doc: SongDocument): { index: number; address: string } | undefined {
  const inside = doc.blocks
    .filter((block) => block.kind === 'video')
    .flatMap((block) => doc.lines.map((_, i) => i).slice(block.heading! + 1, block.wordsEnd))
    .filter((i) => !isBlank(doc.lines[i]) && !isDivider(doc.lines[i]));
  const index = inside.find((i) => findYouTubeVideo(doc.lines[i].text)) ?? inside[0];
  if (index === undefined) return undefined;
  const text = doc.lines[index].text;
  return { index, address: WEB_ADDRESS.exec(text)?.[0] ?? text.trim() };
}

export interface SheetOccurrence {
  line: number;
  /** Where the link is in its line. */
  from: number;
  to: number;
  inSection: boolean;
  label: string;
  url: string;
}

/** The links that are files of the song: those of the files section first, then chart links outside the lyrics. */
export function sheetOccurrences(doc: SongDocument): SheetOccurrence[] {
  const kindAt = (i: number) => doc.blocks.find((block) => i >= block.start && i < block.end)?.kind;
  const found = doc.lines.flatMap((line, i) => {
    const kind = kindAt(i);
    if (kind === 'lyrics') return [];
    return [...line.text.matchAll(MARKDOWN_LINK)].flatMap((match): SheetOccurrence[] => {
      const label = match[1].trim();
      const url = match[2].trim();
      const href = safeHref(url);
      if (!href || (kind !== 'sheets' && !isSheetLink(label, href))) return [];
      return [{ line: i, from: match.index!, to: match.index! + match[0].length, inSection: kind === 'sheets', label, url }];
    });
  });
  return [...found.filter((link) => link.inSection), ...found.filter((link) => !link.inSection)];
}
