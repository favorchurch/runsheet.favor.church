'use client';

import { readLibrary } from '@/server-actions/v3/songs/readLibrary';
import { readLibraryWords } from '@/server-actions/v3/songs/readLibraryWords';
import { readSong } from '@/server-actions/v3/songs/readSong';
import { readSongHistory, readSongUsage } from '@/server-actions/v3/songs/readSongUsage';
import { SongsScreen, type SongsLoaders } from './SongsScreen';

const LOADERS: SongsLoaders = {
  library: readLibrary,
  words: readLibraryWords,
  usage: readSongUsage,
  song: readSong,
  history: readSongHistory,
};

export function SongsPageClient() {
  return <SongsScreen loaders={LOADERS} />;
}
