/**
 * A song's Content as lines, and what each part of it is. Read the way `parseRockSongContent` reads it, so
 * that the form shows what the song page shows. A line keeps its own ending, so what is not edited stays
 * byte for byte.
 */
import { findYouTubeVideo, isSheetHeading, isSheetLink, isVideoHeading, MARKDOWN_LINK, readMetaLine } from '@/lib/songParser';
import { safeHref } from '@/lib/safeHref';
import { hasWords } from '@/lib/v3/songs/library';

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
  /** After the last line with words. What follows, to `end`, is blank lines, dividers, facts and file links. */
  wordsEnd: number;
  end: number;
  words: string;
  /** Lines among the words that are not words: facts and file links. They stay when the words change. */
  asides: number[];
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

export const BULLET = /^\s*(?:[-*+]\s+)?/;
/** Whether nothing but a bullet and separators is left of a line. */
export const isEmptied = (text: string) => !text.replace(BULLET, '').replace(/^[\s|,;/·•-]+$/, '').trim();

/** A line that is only chart links: files of the song, not words, also among the lyrics. */
export function isFileLine(text: string): boolean {
  const links = [...text.matchAll(MARKDOWN_LINK)];
  return (
    links.length > 0 &&
    isEmptied(text.replace(MARKDOWN_LINK, '')) &&
    links.every((link) => {
      const href = safeHref(link[2].trim());
      return href !== null && isSheetLink(link[1].trim(), href);
    })
  );
}

/** Whether a fact value or a line can be a video: it holds a web or YouTube address. */
export const holdsAddress = (text: string) => /https?:\/\/|youtu\.?be/i.test(text);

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
    const media = head !== null && (isSheetHeading(title) || isVideoHeading(title));
    const isAside = (i: number) => Boolean(factAt[i]) || (!media && isFileLine(lines[i].text));
    const text = inside.filter((i) => !isAside(i) && !isDivider(lines[i]));
    const words = text.map((i) => lines[i].text).join('\n').trim();
    const wordsEnd = (text.filter((i) => !isBlank(lines[i])).at(-1) ?? (head ?? start - 1)) + 1;
    const asides = inside.filter((i) => i < wordsEnd && isAside(i));
    let kind: Block['kind'] = 'lyrics';
    if (head === null) kind = hasWords(words) ? 'lyrics' : 'other';
    else if (isSheetHeading(title)) kind = 'sheets';
    // Under "YouTube" there are no lyrics. Another video heading may name a section of them.
    else if (isVideoHeading(title) && (/^you ?tube/i.test(title) || holdsAddress(words) || !hasWords(words))) kind = 'video';
    return { kind, heading: head, title, start, wordsEnd, end, words, asides };
  });

  return { lines, facts, hasDivider: divider >= 0, bodyStart, blocks };
}

/** The fact line that counts for a detail: of the first label with a usable value, its last line. */
export function effectiveFact(doc: SongDocument, labels: readonly string[], usable: (value: string) => boolean = Boolean): Fact | undefined {
  for (const label of labels) {
    const last = doc.facts.filter((fact) => fact.label === label).at(-1);
    if (last?.value && usable(last.value)) return last;
  }
  return undefined;
}

/** The lines of the video sections that hold an address which is no chart. */
export function videoSectionLines(doc: SongDocument): number[] {
  return doc.blocks
    .filter((block) => block.kind === 'video')
    .flatMap((block) => doc.lines.map((_, i) => i).slice(block.heading! + 1, block.wordsEnd))
    .filter((i) => {
      const { text } = doc.lines[i];
      return holdsAddress(text) && (Boolean(findYouTubeVideo(text)) || !isFileLine(text));
    });
}

/** The line of the video section that holds the video, and its address. */
export function videoLine(doc: SongDocument): { index: number; address: string } | undefined {
  const inside = videoSectionLines(doc);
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
    if (kind === 'lyrics' && !isFileLine(line.text)) return [];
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
