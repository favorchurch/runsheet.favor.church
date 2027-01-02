import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { readLibrary } from '@/server-actions/v3/songs/readLibrary';
import { EMPTY_ADDRESS, searchIndex, visibleSongs } from '@/v3/songs/view';
import { ToolInputError, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { ACCESS_INCOMPLETE, accessIncomplete, id, oneLine, parsed, refuseUnread, written } from '../words';

const input = z.object({ query: z.string().trim().min(1).max(100).optional(), songId: id.optional() }).strict();
type Input = z.infer<typeof input>;

const UNREAD = 'The songs could not be read from Rock just now. Try again in a moment.';

/** The most songs one search gives. */
const MOST = 50;

/** From the read of the song sheet, which also names the parts that hold only links. The Songs page leaves those out. */
async function oneSong(songId: number) {
  const { success, song } = await rockGetSongDetails({ songId });
  if (!success) throw new ToolRefusal(UNREAD);
  if (!song) throw new ToolRefusal('That song was not found.');
  const facts = {
    songId: song.id,
    title: oneLine(song.title),
    songwriter: oneLine(song.artist) || null,
    artist: oneLine(song.performer) || null,
    libraryKey: oneLine(song.key) || null,
    bpm: oneLine(song.bpm) || null,
    timeSignature: oneLine(song.timeSignature) || null,
    ccli: oneLine(song.ccli) || null,
    themes: oneLine(song.themes) || null,
    parts: song.sections.map(({ title }) => oneLine(title)).filter(Boolean),
    sheetMusic: song.sheetMusicLinks.map(({ label, url }) => ({ label: oneLine(label), url: oneLine(url, 1_000) })),
    video: oneLine(song.youtubeUrl, 1_000) || null,
  };
  const lines = [
    `${facts.title} [songId ${facts.songId}]`,
    ...(
      [
        ['Songwriter', facts.songwriter],
        ['Artist', facts.artist],
        ['Key in the library', facts.libraryKey],
        ['BPM', facts.bpm],
        ['Time signature', facts.timeSignature],
        ['CCLI', facts.ccli],
        ['Themes', facts.themes],
        ['Parts', facts.parts.join(', ')],
        ['Sheet music', facts.sheetMusic.map(({ label, url }) => `${label}: ${url}`).join(', ')],
        ['Video', facts.video],
      ] as const
    ).flatMap(([label, value]) => (value ? [`${label}: ${value}`] : [])),
  ];
  return { text: [...written(lines), 'The lyrics are on the song sheet in Runsheet.'].join('\n'), data: { song: facts }, screen: {} };
}

/** The list of the Songs page, by its own read and its own Find. Lyrics are not searched. For editors the archived songs come last. */
async function search(query: string | undefined, session: CallerSession) {
  const read = await readLibrary();
  if (!read.ok) {
    refuseUnread(session);
    throw new ToolRefusal(oneLine(read.error) || UNREAD);
  }
  const index = searchIndex(read.songs);
  const listed = (archived: boolean) => visibleSongs(read.songs, { ...EMPTY_ADDRESS, find: query ?? '', archived }, index, undefined);
  const fitting = [...listed(false), ...(read.canEdit ? listed(true) : [])];
  // Only the right to edit adds songs, so an unread access takes nothing from someone who has it.
  const incomplete = !read.canEdit && accessIncomplete(session);
  if (!fitting.length && incomplete) refuseUnread(session);
  const found = fitting.slice(0, MOST).map((song) => ({
    songId: song.id,
    title: oneLine(song.title),
    songwriter: oneLine(song.artist) || null,
    artist: oneLine(song.performer) || null,
    ...(song.archived ? { archived: true } : {}),
  }));
  const left = fitting.length - found.length;
  const lines = found.map((song) => `- ${[song.title, song.songwriter && `songwriter ${song.songwriter}`, song.artist && `artist ${song.artist}`, song.archived && 'archived'].filter(Boolean).join(', ')} [songId ${song.songId}]`);
  return {
    text: [
      ...(lines.length ? written(lines) : ['No song fits. Lyrics are not searched here.']),
      ...(left ? [`${left} more fit and are not shown. Give more words.`] : []),
      ...(incomplete ? [ACCESS_INCOMPLETE] : []),
    ].join('\n'),
    data: { songs: found, notShown: left, accessIncomplete: incomplete },
    screen: {},
  };
}

export const songs: McpTool<CallerSession, Input> = {
  name: 'runsheet_songs',
  title: 'Songs',
  description:
    'Finds songs of the church song library by words in the title, songwriter, artist (the band or performer), themes or CCLI number, at most 50, or gives one song by songId: songwriter, artist, library key, tempo, themes, its parts, sheet music and video links. It does not give lyrics, and it does not say when a song is sung: use runsheet_service_details for the songs of a service.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', maxLength: 100, description: 'Words as they stand in the title, songwriter, artist, themes or CCLI number. Left out with no songId: the first songs by title.' },
      songId: { type: 'integer', minimum: 1, description: 'One song, from an earlier answer or from runsheet_service_details.' },
    },
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => {
    const asked = parsed(input, raw);
    if (asked.query && asked.songId) throw new ToolInputError('songId: give words or a songId, not both.');
    return asked;
  },
  run: async ({ query, songId }, { session }) => (songId ? oneSong(songId) : search(query, session)),
};
