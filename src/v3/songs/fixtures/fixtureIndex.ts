import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Songs, the library (issue 669), at /dev/v3/S669-*. Made-up songs; nothing reads Rock. */
export const songsFixtures: Record<string, ComponentType> = {
  'S669-service': dynamic(() => screens().then((m) => m.ServiceOpen)),
  'S669-service-live': dynamic(() => screens().then((m) => m.ServiceOpenLive)),
  'S669-library': dynamic(() => screens().then((m) => m.Library)),
  'S669-library-editor': dynamic(() => screens().then((m) => m.LibraryEditor)),
  'S669-library-reader': dynamic(() => screens().then((m) => m.LibraryReader)),
  'S669-library-missing-key': dynamic(() => screens().then((m) => m.LibraryMissingKey)),
  'S669-library-key-g-last-sung': dynamic(() => screens().then((m) => m.LibraryKeyGLastSung)),
  'S669-library-archived': dynamic(() => screens().then((m) => m.LibraryArchived)),
  'S669-library-nothing-found': dynamic(() => screens().then((m) => m.LibraryNothingFound)),
  'S669-library-loading': dynamic(() => screens().then((m) => m.LibraryLoading)),
  'S669-library-error': dynamic(() => screens().then((m) => m.LibraryError)),
  'S669-library-empty': dynamic(() => screens().then((m) => m.LibraryEmpty)),
  'S669-library-offline': dynamic(() => screens().then((m) => m.LibraryOffline)),
  'S669-library-live': dynamic(() => screens().then((m) => m.LibraryLive)),
  'S669-library-usage-loading': dynamic(() => screens().then((m) => m.LibraryUsageLoading)),
  'S669-library-usage-error': dynamic(() => screens().then((m) => m.LibraryUsageError)),
  'S669-library-500': dynamic(() => screens().then((m) => m.LibraryFiveHundred)),
  'S669-library-pages': dynamic(() => screens().then((m) => m.LibraryPages)),
  'S669-library-refresh': dynamic(() => screens().then((m) => m.LibraryRefresh)),
  'S669-artists': dynamic(() => screens().then((m) => m.Artists)),
  'S669-artists-error': dynamic(() => screens().then((m) => m.ArtistsError)),
  'S669-song': dynamic(() => screens().then((m) => m.SongAdmin)),
  'S669-song-editor': dynamic(() => screens().then((m) => m.SongEditor)),
  'S669-song-reader': dynamic(() => screens().then((m) => m.SongReaderScene)),
  'S669-song-archived': dynamic(() => screens().then((m) => m.SongArchived)),
  'S669-song-reader-archived': dynamic(() => screens().then((m) => m.SongReaderArchived)),
  'S669-song-long': dynamic(() => screens().then((m) => m.SongLong)),
  'S669-song-empty': dynamic(() => screens().then((m) => m.SongEmpty)),
  'S669-song-offline': dynamic(() => screens().then((m) => m.SongOffline)),
  'S669-song-count-loading': dynamic(() => screens().then((m) => m.SongCountLoading)),
  'S669-song-count-error': dynamic(() => screens().then((m) => m.SongCountError)),
  'S669-song-history-open': dynamic(() => screens().then((m) => m.SongHistoryOpen)),
  'S669-song-history-loading': dynamic(() => screens().then((m) => m.SongHistoryLoading)),
  'S669-song-history-error': dynamic(() => screens().then((m) => m.SongHistoryError)),
  'S669-song-error': dynamic(() => screens().then((m) => m.SongError)),
  'S669-edit': dynamic(() => screens().then((m) => m.Edit)),
  // The same form: its question needs a change first, which the address cannot hold.
  'S669-edit-leave': dynamic(() => screens().then((m) => m.EditLeave)),
  'S669-edit-check': dynamic(() => screens().then((m) => m.EditCheck)),
  'S669-edit-not-saved': dynamic(() => screens().then((m) => m.EditNotSaved)),
  'S669-edit-conflict': dynamic(() => screens().then((m) => m.EditConflict)),
  'S669-edit-offline': dynamic(() => screens().then((m) => m.EditOffline)),
  'S669-new': dynamic(() => screens().then((m) => m.NewSong)),
  'S669-song-sheet': dynamic(() => screens().then((m) => m.ServiceSongSheet)),
  'S669-song-sheet-archived': dynamic(() => screens().then((m) => m.ServiceSongSheetArchived)),
};
