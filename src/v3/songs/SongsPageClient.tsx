'use client';

import { Fragment, useRef } from 'react';
import { checkSongTitle } from '@/server-actions/v3/songs/checkSongTitle';
import { readArtistsPage } from '@/server-actions/v3/songs/readArtistsPage';
import { readSong } from '@/server-actions/v3/songs/readSong';
import { readSongForm } from '@/server-actions/v3/songs/readSongForm';
import { readSongsPage } from '@/server-actions/v3/songs/readSongsPage';
import { readPageUsage, readSongHistory } from '@/server-actions/v3/songs/readSongUsage';
import { addSong, saveSong } from '@/server-actions/v3/songs/saveSong';
import type { PageRead } from '@/v3/arrival/AccessGate';
import { useAccessCheck, useConfirmedViewer, useRefusedRead } from '@/v3/arrival/home/useSavedCopy';
import { ACCESS_ENDED, isOfAnother } from '@/v3/shell/readAccess';
import { useShell } from '@/v3/shell/ShellContext';
import { SongsPending, SongsScreen, type SongsLoaders } from './SongsScreen';

const LOADERS: SongsLoaders = {
  page: readSongsPage,
  artists: readArtistsPage,
  usage: readPageUsage,
  song: readSong,
  history: readSongHistory,
  editing: { form: readSongForm, save: saveSong, add: addSong, title: checkSongTitle },
};

/**
 * /songs in the app, with the rules of AccessGate: a read with another stamp than the newest one is refused, and
 * for another person the page starts afresh. It differs in one thing. When the same person's own access changes,
 * also while the page's own read is refused, the screen stays and reads its songs again with the access they have
 * now: what is typed in a form, the scroll place and a playing video are kept.
 */
export function SongsPageClient({ stamp, readAt }: PageRead) {
  useAccessCheck(stamp, readAt);
  const shell = useShell();
  const person = String(useConfirmedViewer()?.personId ?? stamp ?? '');
  const refused = useRefusedRead(stamp, readAt);
  /** Who has the screen open. A first read that is refused opens none. */
  const openFor = useRef<string | null>(null);
  const another = shell !== null && (shell.revokedBy === ACCESS_ENDED || (stamp !== undefined && isOfAnother(shell, stamp)));
  if (another || (refused && openFor.current !== person)) {
    openFor.current = null;
    return <SongsPending />;
  }
  openFor.current = person;
  return (
    <Fragment key={person}>
      <SongsScreen access={(refused ? shell?.newest?.stamp : stamp) ?? ''} loaders={LOADERS} />
    </Fragment>
  );
}
