'use client';

import { readLibrary } from '@/server-actions/v3/songs/readLibrary';
import { readLibraryWords } from '@/server-actions/v3/songs/readLibraryWords';
import { readSongUsage } from '@/server-actions/v3/songs/readSongUsage';
import { SongsScreen, type SongsLoaders } from './SongsScreen';

const LOADERS: SongsLoaders = { library: readLibrary, words: readLibraryWords, usage: readSongUsage };

export function SongsPageClient() {
  return <SongsScreen loaders={LOADERS} />;
}
