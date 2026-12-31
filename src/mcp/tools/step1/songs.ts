import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { canUserEditRunsheet } from '@/lib/permissions';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { rockSearchSongs } from '@/server-actions/rockSearchSongs';
import { ToolInputError, ToolRefusal, type McpTool } from '../../kernel/app-mcp';
import { id, oneLine, parsed, refuseUnread, written } from '../words';

const input = z.object({ query: z.string().trim().min(1).max(100).optional(), songId: id.optional() }).strict();
type Input = z.infer<typeof input>;

const UNREAD = 'The songs could not be read from Rock just now. Try again in a moment.';

async function oneSong(songId: number) {
  const { success, song } = await rockGetSongDetails({ songId });
  if (!success) throw new ToolRefusal(UNREAD);
  if (!song) throw new ToolRefusal('That song was not found.');
  const facts = {
    songId: song.id,
    title: oneLine(song.title),
    artist: oneLine(song.artist) || null,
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

export const songs: McpTool<CallerSession, Input> = {
  name: 'runsheet_songs',
  title: 'Songs',
  description:
    'Finds songs of the church song library by words in the title, for people who may edit runsheets, or gives anyone one song by songId: artist, library key, tempo, themes, its parts, sheet music and video links. It does not give lyrics, and it does not say when a song is sung: use runsheet_service_details for the songs of a service.',
  step: 1,
  class: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', maxLength: 100, description: 'Words from the title. Left out with no songId: the first songs by title.' },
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
  run: async ({ query, songId }, { session }) => {
    if (songId) return oneSong(songId);
    // The page has the song search in the activity editor. The sheet of a song in a service opens for viewers too.
    if (!canUserEditRunsheet(session)) {
      refuseUnread(session);
      throw new ToolRefusal('Only runsheet editors can search the songs. Take a songId from runsheet_service_details.');
    }
    const read = await rockSearchSongs(query);
    if (!read.success) throw new ToolRefusal(UNREAD);
    const found = read.songs.map((song) => ({ songId: song.id, title: oneLine(song.cleanTitle) }));
    return {
      text: (found.length ? written(found.map((song) => `- ${song.title} [songId ${song.songId}]`)) : ['No song fits.']).join('\n'),
      data: { songs: found },
      screen: {},
    };
  },
};
