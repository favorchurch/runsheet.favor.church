'use client';

import { readLibrary } from '@/server-actions/v3/songs/readLibrary';
import { readLibraryWords } from '@/server-actions/v3/songs/readLibraryWords';
import { readSong } from '@/server-actions/v3/songs/readSong';
import { readSongHistory, readSongUsage } from '@/server-actions/v3/songs/readSongUsage';
import { AccessGate, type PageRead } from '@/v3/arrival/AccessGate';
import { SongsScreen, type SongsLoaders } from './SongsScreen';

const LOADERS: SongsLoaders = {
  library: readLibrary,
  words: readLibraryWords,
  usage: readSongUsage,
  song: readSong,
  history: readSongHistory,
};

/**
 * /songs in the app. The screen asks for its songs itself, so it starts afresh when the person's access changed:
 * nothing read with the earlier access stays. The filters, Find and the open song are in the address.
 */
export function SongsPageClient({ stamp, readAt }: PageRead) {
  return (
    <AccessGate stamp={stamp} readAt={readAt}>
      <SongsScreen key={stamp ?? ''} loaders={LOADERS} />
    </AccessGate>
  );
}
