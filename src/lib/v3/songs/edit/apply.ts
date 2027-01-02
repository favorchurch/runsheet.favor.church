/**
 * Writes changed details into a song's Content, touching only their lines.
 */
import { findYouTubeVideo, isSheetLink, META_LABELS } from '@/lib/songParser';
import type { SheetMusicLink } from '@/types/Song';
import { safeHref } from '@/lib/safeHref';
import {
  analyze,
  BULLET,
  effectiveFact,
  holdsAddress,
  isBlank,
  isDivider,
  isEmptied,
  newLine,
  sheetOccurrences,
  splitLines,
  videoLine,
  videoSectionLines,
  type Block,
  type Line,
  type SheetOccurrence,
} from './document';
import { changedDetails, normalizeSong, normalizeWords, type EditableSection, type SongChanges } from './model';

type FactDetail = 'artist' | 'performer' | 'ccli' | 'key' | 'themes' | 'bpm' | 'time';
/** The order the facts of a song are written in. */
const FACTS: Array<[FactDetail, string]> = [
  ['artist', 'Artist'],
  ['performer', 'Performer'],
  ['ccli', 'CCLI'],
  ['key', 'Key'],
  ['themes', 'Themes'],
  ['bpm', 'BPM'],
  ['time', 'Time Signature'],
];

const factText = (song: SongChanges, detail: FactDetail) =>
  detail === 'themes' ? (song.themes ?? []).join(', ') : (song[detail] ?? '');

const sectionText = ({ title, content }: EditableSection) => [...(title ? [`## ${title}`] : []), ...(content ? [content] : [])].join('\n');
const sheetText = ({ label, url }: SheetMusicLink) => `[${label}](${url})`;

/** The Content of a song that had none, in the usual layout. */
function compose(song: SongChanges): string {
  const facts = FACTS.filter(([detail]) => factText(song, detail)).map(([detail, label]) => `**${label}:** ${factText(song, detail)}`);
  const lyrics = (song.sections ?? []).map(sectionText).join('\n\n');
  const media = [
    song.youtubeUrl ? `## YouTube\n${song.youtubeUrl}` : '',
    song.sheets?.length ? `## Sheet Music\n${song.sheets.map((sheet) => `- ${sheetText(sheet)}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  if (!facts.length && !lyrics && !media) return '';
  return [...facts, '---', ...(lyrics ? [lyrics] : []), ...(media ? [...(lyrics ? ['', '---'] : []), media] : [])].join('\n');
}

/** The fact line at `index` with a new value, keeping its label. */
function withValue(lines: Line[], index: number, value: string): Line[] {
  const label = /^\s*\*\*.*?:\*\*/.exec(lines[index].text)![0];
  return lines.with(index, { ...lines[index], text: `${label} ${value}` });
}

function setFact(lines: Line[], detail: FactDetail, value: string): Line[] {
  const doc = analyze(lines);
  const labels: readonly string[] = META_LABELS[detail];
  const mine = doc.facts.filter((fact) => labels.includes(fact.label));
  if (!value) return lines.filter((_, i) => !mine.some((fact) => fact.index === i));

  const target = effectiveFact(doc, labels) ?? mine.at(-1);
  if (target) return withValue(lines, target.index, value);
  const at = FACTS.findIndex(([name]) => name === detail);
  const later: readonly string[] = FACTS.slice(at + 1).flatMap(([name]) => [...META_LABELS[name]]);
  const before = doc.facts.find((fact) => later.includes(fact.label))?.index;
  const index = before ?? (doc.facts.at(-1)?.index ?? -1) + 1;
  return lines.toSpliced(index, 0, newLine(`**${FACTS[at][1]}:** ${value}`));
}

/** One step from the old list to the new: kept or changed (both), removed (old only) or added (new only). */
interface Step {
  was?: number;
  now?: number;
}

/** The longest common run stays where it is; what is left between is paired off as changes. */
function steps<A, B>(old: A[], next: B[], same: (a: A, b: B) => boolean): Step[] {
  const length = old.map(() => new Array<number>(next.length).fill(0));
  const at = (i: number, j: number) => length[i]?.[j] ?? 0;
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      length[i][j] = same(old[i], next[j]) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const result: Step[] = [];
  let removed: number[] = [];
  let added: number[] = [];
  const pair = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k++) result.push({ was: removed[k], now: added[k] });
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && same(old[i], next[j])) {
      pair();
      result.push({ was: i++, now: j++ });
    } else if (j >= next.length || (i < old.length && at(i + 1, j) >= at(i, j + 1))) removed.push(i++);
    else added.push(j++);
  }
  pair();
  return result;
}

const sameWords = (block: Block, section: EditableSection) => normalizeWords(block.words) === section.content;
const sameSection = (block: Block, section: EditableSection) => block.title === section.title && sameWords(block, section);

/** A section's lines with its new name or words. What did not change keeps its lines. */
function rewrite(lines: Line[], block: Block, section: EditableSection): Line[] {
  const head =
    block.heading !== null && section.title === block.title
      ? [lines[block.heading]]
      : section.title
        ? [newLine(`## ${section.title}`)]
        : [];
  const body = lines.slice(block.heading === null ? block.start : block.start + 1, block.wordsEnd);
  if (sameWords(block, section)) return [...head, ...body];
  const first = body.findIndex((line) => !isBlank(line));
  const gap = first > 0 ? body.slice(0, first) : [];
  const words = section.content ? section.content.split('\n').map(newLine) : [];
  return [...head, ...gap, ...words, ...block.asides.map((i) => lines[i])];
}

function setSections(lines: Line[], sections: EditableSection[]): Line[] {
  const doc = analyze(lines);
  const old = doc.blocks.filter((block) => block.kind === 'lyrics');
  const plan = steps(old, sections, sameSection);
  /** A section that moved takes its lines along. */
  const linesOf = (section: EditableSection) => {
    const moved = old.find((block) => sameSection(block, section));
    return moved
      ? lines.slice(moved.start, moved.wordsEnd).filter((_, i) => !moved.asides.includes(moved.start + i))
      : splitLines(sectionText(section)).map(({ text }) => newLine(text));
  };

  if (!old.length) {
    const added = sections.flatMap((section, i) => [...(i ? [newLine('')] : []), ...linesOf(section)]);
    if (!added.length) return lines;
    const rest = lines.slice(doc.bodyStart);
    const next = rest.find((line) => !isBlank(line));
    return [
      ...lines.slice(0, doc.bodyStart),
      ...(!doc.hasDivider && doc.bodyStart ? [newLine('---')] : []),
      ...added,
      ...(next ? [newLine(''), ...(isDivider(next) ? [] : [newLine('---')])] : []),
      ...rest,
    ];
  }

  // Lyrics with no heading would be part of a video or files section that stands before the first section.
  const behindMedia = doc.blocks.slice(0, doc.blocks.indexOf(old[0])).some((block) => block.kind === 'video' || block.kind === 'sheets');
  if (behindMedia && sections[0] && !sections[0].title) {
    const rest = setSections(lines, sections.slice(1));
    return rest.toSpliced(analyze(rest).bodyStart, 0, ...linesOf(sections[0]), newLine(''));
  }

  // What each old section becomes, and which new ones follow it (-1: come before the first).
  const becomes = new Map<number, EditableSection>();
  const follows = new Map<number, EditableSection[]>();
  let last = -1;
  for (const { was, now } of plan) {
    if (was !== undefined) {
      last = was;
      if (now !== undefined) becomes.set(was, sections[now]);
    } else follows.set(last, [...(follows.get(last) ?? []), sections[now!]]);
  }

  const out = lines.slice(0, doc.bodyStart);
  for (const block of doc.blocks) {
    const at = old.indexOf(block);
    if (at < 0) {
      out.push(...lines.slice(block.start, block.end));
      continue;
    }
    const section = becomes.get(at);
    const after = lines.slice(block.wordsEnd, block.end);
    if (at === 0) for (const added of follows.get(-1) ?? []) out.push(...linesOf(added), newLine(''));
    if (section) out.push(...(sameSection(block, section) ? lines.slice(block.start, block.wordsEnd) : rewrite(lines, block, section)));
    else out.push(...block.asides.map((i) => lines[i]));
    for (const added of follows.get(at) ?? []) out.push(newLine(''), ...linesOf(added));
    // A removed section takes its blank lines with it. A divider stays.
    out.push(...(section || follows.has(at) ? after : after.filter((line) => !isBlank(line))));
  }
  return out;
}

/** A block at the end of the song, after a divider when no video or files section is there yet. */
function appendMedia(lines: Line[], block: Line[]): Line[] {
  const end = lines.findLastIndex((line) => !isBlank(line)) + 1;
  const head = lines.slice(0, end);
  const hasMedia = analyze(lines).blocks.some((one) => one.kind === 'video' || one.kind === 'sheets');
  const gap = !head.length || isDivider(head.at(-1)!) ? [] : [newLine(''), ...(hasMedia ? [] : [newLine('---')])];
  return [...head, ...gap, ...block];
}

/** Takes out the video and files sections that hold nothing any more. Their dividers stay. */
function dropEmpty(lines: Line[], kind: 'video' | 'sheets'): Line[] {
  const gone = new Set<number>();
  for (const block of analyze(lines).blocks) {
    if (block.kind !== kind || block.words) continue;
    for (let i = block.start; i < block.end; i++) if (!isDivider(lines[i])) gone.add(i);
  }
  return lines.filter((_, i) => !gone.has(i));
}

function setVideo(lines: Line[], url: string): Line[] {
  const doc = analyze(lines);
  const labels: readonly string[] = META_LABELS.youtubeUrl;
  if (!url) {
    const shown = videoLine(doc)?.index;
    const inSection = new Set(videoSectionLines(doc).filter((i) => i === shown || findYouTubeVideo(lines[i].text)));
    const facts = new Set(doc.facts.filter((fact) => labels.includes(fact.label) && holdsAddress(fact.value)).map((fact) => fact.index));
    const left = lines.filter((_, i) => !inSection.has(i) && !facts.has(i));
    return inSection.size ? dropEmpty(left, 'video') : left;
  }

  const fact = effectiveFact(doc, labels, holdsAddress);
  if (fact) return withValue(lines, fact.index, url);
  const line = videoLine(doc);
  if (line) {
    const { text, eol } = lines[line.index];
    return lines.with(line.index, { eol, text: text.replace(line.address, () => url) });
  }
  const empty = doc.blocks.find((block) => block.kind === 'video');
  if (empty) return lines.toSpliced(empty.heading! + 1, 0, newLine(url));
  const block = [newLine('## YouTube'), newLine(url)];
  const files = doc.blocks.find((one) => one.kind === 'sheets');
  return files ? lines.toSpliced(files.start, 0, ...block, newLine('')) : appendMedia(lines, block);
}

const sameLink = (a: SheetOccurrence, b: SheetMusicLink) => a.label === b.label && a.url === b.url;

function setSheets(lines: Line[], sheets: SheetMusicLink[]): Line[] {
  const old = sheetOccurrences(analyze(lines));
  const changed = new Map<SheetOccurrence, SheetMusicLink | null>();
  /** New lines, after the line of an old link of the files section, or (null) with none to follow. */
  const added: Array<{ after: SheetOccurrence | null; link: SheetMusicLink }> = [];
  let last: SheetOccurrence | null = null;
  for (const { was, now } of steps(old, sheets, sameLink)) {
    const link = now === undefined ? null : sheets[now];
    if (was === undefined) {
      added.push({ after: last, link: link! });
      continue;
    }
    const found = old[was];
    // Outside the files section a link is only read when its name or address says it is a chart.
    const readable = !link || found.inSection || isSheetLink(link.label, safeHref(link.url) ?? '');
    if (!link || !sameLink(found, link)) changed.set(found, readable ? link : null);
    if (link && !readable) added.push({ after: last, link });
    if (found.inSection) last = found;
  }

  /** A link that moved takes its line along, when the line holds nothing else. */
  const lineFor = (link: SheetMusicLink): Line => {
    const moved = old.find(
      (one) => sameLink(one, link) && lines[one.line].text.replace(BULLET, '').trim() === lines[one.line].text.slice(one.from, one.to),
    );
    if (moved) return newLine(lines[moved.line].text);
    const bullet = old[0] ? BULLET.exec(lines[old[0].line].text)![0] : '- ';
    return newLine(`${bullet}${sheetText(link)}`);
  };

  const out: Line[] = [];
  const noAnchor = added.filter((entry) => !entry.after).map((entry) => lineFor(entry.link));
  const section = analyze(lines).blocks.find((block) => block.kind === 'sheets');
  for (const [i, line] of lines.entries()) {
    const edits = [...changed].filter(([found]) => found.line === i).sort(([a], [b]) => b.from - a.from);
    let text = line.text;
    for (const [found, link] of edits) text = text.slice(0, found.from) + (link ? sheetText(link) : '') + text.slice(found.to);
    if (!edits.length || !isEmptied(text)) out.push({ ...line, text });
    if (section?.heading === i) out.push(...noAnchor);
    for (const entry of added.filter((one) => one.after?.line === i)) out.push(lineFor(entry.link));
  }
  const whole = section || !noAnchor.length ? out : appendMedia(out, [newLine('## Sheet Music'), ...noAnchor]);
  return dropEmpty(whole, 'sheets');
}

/**
 * The Content with the details that differ between `base` and `next` written in. Only their lines change, and
 * with no difference the result is the same string. The title is not part of the Content.
 */
export function applySongEdit(content: string, base: SongChanges, next: SongChanges): string {
  const changed = changedDetails(base, next).filter((detail) => detail !== 'title');
  if (!changed.length) return content;
  const song = normalizeSong(Object.fromEntries(changed.map((detail) => [detail, next[detail]])));
  if (!content.trim()) return compose(song);

  let lines = splitLines(content);
  for (const [detail] of FACTS) if (changed.includes(detail)) lines = setFact(lines, detail, factText(song, detail));
  if (song.sections) lines = setSections(lines, song.sections);
  if (song.youtubeUrl !== undefined) lines = setVideo(lines, song.youtubeUrl);
  if (song.sheets) lines = setSheets(lines, song.sheets);

  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const ends = content.endsWith('\n');
  return lines.map((line, i) => line.text + (i < lines.length - 1 || ends ? line.eol || eol : '')).join('');
}
