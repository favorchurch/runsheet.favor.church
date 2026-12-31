'use client';

import { MusicalNoteIcon } from '@heroicons/react/24/outline';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import type { WorkspaceSong } from '@/v3/workspace/types';

export interface SongLineProps {
  activityTitle: string;
  songs: readonly WorkspaceSong[];
  songItemId: number | null;
  readOnly: boolean;
  onOpen?: () => void;
}

/**
 * Resolves the songs to display under an activity name: named songs from the library, or a fallback
 * when Rock holds a song item id whose metadata has not loaded yet (matches ActivityEditor).
 */
export function shownActivitySongs(
  songs: readonly WorkspaceSong[] | undefined,
  songItemId: number | null,
): readonly Pick<WorkspaceSong, 'id' | 'title' | 'key'>[] {
  if (songs && songs.length > 0) return songs.slice(0, 1);
  if (songItemId !== null) return [{ id: songItemId, title: 'Song from the library' }];
  return [];
}

/**
 * Song line under an activity name (issue 351 R2, S3): shows the title and key with a music note.
 * Editors tap it to change or remove the song; viewers see it as plain text.
 */
export function SongLine({ activityTitle, songs, songItemId, readOnly, onOpen }: SongLineProps) {
  const shown = shownActivitySongs(songs, songItemId);
  if (shown.length === 0) return null;

  const hasTitleKeys = Boolean(titleKeys(activityTitle));
  const stop = (event: ReactMouseEvent) => event.stopPropagation();

  return (
    <>
      {shown.map((song) => {
        const content = (
          <>
            <MusicalNoteIcon aria-hidden="true" />
            <span className="v3-bk-song-t">{song.title}</span>
            {song.key && !hasTitleKeys ? (
              <>
                {' '}
                <span className="v3-bk-song-k">Original key {song.key}</span>
              </>
            ) : null}
          </>
        );
        return readOnly || !onOpen ? (
          <div key={song.id} className="v3-bk-song">
            {content}
          </div>
        ) : (
          <button
            key={song.id}
            type="button"
            className="v3-bk-song"
            aria-label={'Change or remove song ' + song.title + (song.key && !hasTitleKeys ? ', Original key ' + song.key : '')}
            onMouseDown={stop}
            onDoubleClick={stop}
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
          >
            {content}
          </button>
        );
      })}
    </>
  );
}
