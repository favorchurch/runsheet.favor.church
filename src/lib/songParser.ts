import { SongDetails, SongSection, SheetMusicLink } from '@/types/Song';
import { cleanSongTitle } from './songUtils';
import { safeHref } from './safeHref';

/**
 * The one rule for what is a video: watch?v=, embed, shorts, live and v on youtube.com (with www, m, music
 * or no prefix) and youtube-nocookie.com, and youtu.be. A channel or a playlist is no video.
 */
const YOUTUBE_HOST = String.raw`(?:https?:\/\/|(?<![\w./-]))(?:(?:www|m|music)\.)?`;
const YOUTUBE_VIDEO = new RegExp(
  YOUTUBE_HOST +
    String.raw`(?:youtube(?:-nocookie)?\.com\/(?:watch\/?\?(?:[^\s#<>()\[\]"']*&)?v=|(?:embed|shorts|live|v)\/)|youtu\.be\/)` +
    // An embedded playlist or live channel has a word where the video id goes.
    String.raw`(?!(?:videoseries|live_stream)(?![\w-]))([\w-]+)`,
  'i',
);
/** Any YouTube address, a video or not. */
const YOUTUBE_ADDRESS = /https?:\/\/(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>'"\])]+/i;

const trimAddress = (url: string) => url.replace(/[),;.]+$/, '');

/** The first video in a text: its id, and its address when that was written with http or https. */
export function findYouTubeVideo(text: string): { id: string; url: string | null } | null {
  const match = text ? YOUTUBE_VIDEO.exec(text) : null;
  if (!match) return null;
  const address = /^[^\s<>'"\])]+/.exec(text.slice(match.index))?.[0] ?? match[0];
  return { id: match[1], url: /^https?:/i.test(address) ? trimAddress(address) : null };
}

export function extractYouTubeVideoId(urlOrText: string): string | null {
  return findYouTubeVideo(urlOrText)?.id ?? null;
}

/** The address of the first video, or of the first YouTube page when there is no video. */
export function extractYouTubeUrl(urlOrText: string): string | null {
  if (!urlOrText) return null;
  const address = findYouTubeVideo(urlOrText)?.url ?? YOUTUBE_ADDRESS.exec(urlOrText)?.[0];
  return address ? trimAddress(address) : null;
}

/** A markdown link. Its name and its address may each hold one pair of brackets. */
export const MARKDOWN_LINK = /\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g;

/** The labels one detail of a song is stored under. The first one with a value counts. */
export const META_LABELS = {
  /** The songwriters: that is who Rock's artist line names. */
  artist: ['artist', 'artists', 'author', 'writer'],
  /** The band or performer, "Artist" on screen (issue 804). */
  performer: ['performer'],
  version: ['version', 'arrangement'],
  key: ['key', 'original key'],
  bpm: ['bpm', 'tempo'],
  time: ['time signature', 'time'],
  ccli: ['ccli', 'ccli #', 'ccli song no'],
  themes: ['themes', 'theme', 'tags'],
  youtubeUrl: ['youtube', 'video', 'youtube url', 'reference video', 'reference'],
} as const;

/** A `**Label:** value` line. The label is in lower case. */
export function readMetaLine(line: string): { label: string; value: string } | null {
  const match = /^\*\*(.*?):\*\*\s*(.*)$/.exec(line.trim());
  return match ? { label: match[1].trim().toLowerCase(), value: match[2].trim() } : null;
}

/** A section with this name holds the files, not lyrics. */
export function isSheetHeading(title: string): boolean {
  return /sheet music|chord chart/i.test(title);
}

/** A section with this name holds the video, not lyrics. */
export function isVideoHeading(title: string): boolean {
  return /^(?:you ?tube(?: (?:url|link))?|video|reference(?: video)?)\s*:?$/i.test(title.trim());
}

/** Whether a link outside the files section is still a file of the song. */
export function isSheetLink(label: string, url: string): boolean {
  return /sheet|chord|chart|lead|vocal/i.test(label) || url.endsWith('.pdf');
}

export function parseRockSongContent(item: {
  Id: number;
  Title: string;
  Content?: string | null;
}): SongDetails {
  const rawTitle = item.Title || '';
  const cleanTitleStr = cleanSongTitle(rawTitle);
  const rawContent = item.Content || '';
  const rockUrl = `https://rock.favor.church/ContentChannelItem/${item.Id}`;

  const meta: Record<string, string> = {};
  const lines = rawContent.split(/\r?\n/);
  const bodyLines: string[] = [];
  let inMeta = true;
  // A note in brackets right under a fact, above the "---" line, names the recording the song follows.
  const hasMetaEnd = lines.some((line) => line.trim() === '---');
  let afterFact = false;
  let versionNote: string | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    const fact = inMeta ? readMetaLine(trimmed) : null;
    if (fact) {
      meta[fact.label] = fact.value;
      afterFact = true;
      continue;
    }
    if (trimmed === '---') {
      inMeta = false;
      continue;
    }
    if (inMeta && hasMetaEnd && afterFact && /^\(.+\)$/.test(trimmed)) versionNote ??= trimmed;
    afterFact = false;
    bodyLines.push(line);
  }

  const rawBody = bodyLines.join('\n').trim();
  const sectionBlocks = rawBody.split(/(?=\n##\s+)/);

  const sheetMusicLinks: SheetMusicLink[] = [];
  const sections: SongSection[] = [];

  const addLinks = (text: string, wanted: (label: string, url: string) => boolean) => {
    for (const match of text.matchAll(MARKDOWN_LINK)) {
      const label = match[1].trim();
      const url = safeHref(match[2].trim());
      if (url && wanted(label, url) && !sheetMusicLinks.some((l) => l.url === url)) {
        sheetMusicLinks.push({ label, url });
      }
    }
  };
  const factOf = (labels: readonly string[]) => labels.map((label) => meta[label]).find(Boolean);

  for (const block of sectionBlocks) {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) continue;

    if (trimmedBlock.startsWith('##')) {
      const headerMatch = trimmedBlock.match(/^##\s*(.*?)\n([\s\S]*)$/);
      if (headerMatch) {
        const sectionTitle = headerMatch[1].trim();
        const sectionText = headerMatch[2].trim();

        if (isSheetHeading(sectionTitle)) {
          addLinks(sectionText, () => true);
        } else {
          const sectionVideo = findYouTubeVideo(sectionText || sectionTitle);

          sections.push({
            title: sectionTitle,
            content: sectionText,
            isChorus: sectionTitle.toLowerCase().includes('chorus'),
            youtubeVideoId: sectionVideo?.id,
            youtubeUrl: (sectionVideo?.url && safeHref(sectionVideo.url)) || undefined,
          });
        }
      } else {
        const titleOnly = trimmedBlock.replace(/^##\s*/, '').trim();
        const sectionVideo = findYouTubeVideo(titleOnly);

        sections.push({
          title: titleOnly,
          content: '',
          isChorus: titleOnly.toLowerCase().includes('chorus'),
          youtubeVideoId: sectionVideo?.id,
          youtubeUrl: (sectionVideo?.url && safeHref(sectionVideo.url)) || undefined,
        });
      }
    } else {
      const sectionVideo = findYouTubeVideo(trimmedBlock);

      sections.push({
        title: 'Lyrics',
        content: trimmedBlock,
        isChorus: false,
        youtubeVideoId: sectionVideo?.id,
        youtubeUrl: (sectionVideo?.url && safeHref(sectionVideo.url)) || undefined,
      });
    }
  }

  // Also search for sheet music links anywhere in the content or sections. After the files section,
  // so that its links keep the order they are written in.
  addLinks(rawContent, isSheetLink);

  // The video named among the facts, else the one of the video section, else the first one anywhere.
  const videoSource =
    META_LABELS.youtubeUrl.map((label) => meta[label]).find((value) => value && findYouTubeVideo(value)) ||
    sections.find((s) => isVideoHeading(s.title) && findYouTubeVideo(s.content))?.content ||
    rawContent;
  const video = findYouTubeVideo(videoSource);
  const firstSectionWithVideo = sections.find((s) => s.youtubeVideoId || s.youtubeUrl);
  const finalYoutubeVideoId = video?.id || firstSectionWithVideo?.youtubeVideoId;
  const finalYoutubeUrl =
    video?.url ||
    firstSectionWithVideo?.youtubeUrl ||
    (finalYoutubeVideoId ? `https://www.youtube.com/watch?v=${finalYoutubeVideoId}` : undefined);

  return {
    id: item.Id,
    title: rawTitle,
    cleanTitle: cleanTitleStr || rawTitle,
    artist: factOf(META_LABELS.artist),
    performer: factOf(META_LABELS.performer),
    version: factOf(META_LABELS.version),
    versionNote,
    key: factOf(META_LABELS.key),
    bpm: factOf(META_LABELS.bpm),
    timeSignature: factOf(META_LABELS.time),
    ccli: factOf(META_LABELS.ccli),
    themes: factOf(META_LABELS.themes),
    rockUrl,
    sheetMusicLinks,
    sections,
    youtubeVideoId: finalYoutubeVideoId || undefined,
    youtubeUrl: (finalYoutubeUrl && safeHref(finalYoutubeUrl)) || undefined,
    rawContent,
  };
}
