'use client';

import { MusicalNoteIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import type { WorkspaceSong } from '@/v3/workspace/types';

export const SONGS_OFFLINE_NOTE = 'Songs need a connection.';

/** The Add song line an activity with no song shows (issue 251, add-song). */
export interface SongAddProps {
  /** The title cell is the selected cell: the button is then a tab stop, and it is read out. */
  selected: boolean;
  /** Offline the button is off, as the picker's Remove is. */
  offline: boolean;
  onAdd: () => void;
  onKey: (event: ReactKeyboardEvent) => void;
}

export interface SongLineProps {
  activityTitle: string;
  songs: readonly WorkspaceSong[];
  songItemId: number | null;
  readOnly: boolean;
  onOpen?: () => void;
  /** Editors on an activity with no song. Not passed for a heading, a deleted row or a viewer. */
  add?: SongAddProps;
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

const stop = (event: ReactMouseEvent) => event.stopPropagation();

/**
 * Song line under an activity name (issue 351 R2, S3): shows the title and key with a music note.
 * Editors tap it to change or remove the song; viewers see it as plain text. An activity with no song
 * gets the Add song button, which opens the same picker.
 */
export function SongLine({ activityTitle, songs, songItemId, readOnly, onOpen, add }: SongLineProps) {
  const shown = shownActivitySongs(songs, songItemId);
  if (shown.length === 0) {
    return readOnly || !add ? null : <AddSong activityTitle={activityTitle} {...add} />;
  }

  const hasTitleKeys = Boolean(titleKeys(activityTitle));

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

/**
 * The quiet Add song button (issue 251, add-song). It sits on the right of the start-time line, out of the flow
 * (bulk.css), so it takes no height and no row grows. Off the selected cell it is hidden from assistive technology
 * and out of the tab order; the grid's own Tab reaches it from the selected title.
 */
function AddSong({ activityTitle, selected, offline, onAdd, onKey }: SongAddProps & { activityTitle: string }) {
  return (
    <button
      type="button"
      className="v3-bk-song v3-bk-song-add"
      tabIndex={selected ? 0 : -1}
      aria-hidden={selected ? undefined : true}
      aria-label={'Add song to ' + (activityTitle || 'Untitled activity')}
      disabled={offline}
      title={offline ? SONGS_OFFLINE_NOTE : undefined}
      onMouseDown={stop}
      onDoubleClick={stop}
      onClick={(event) => {
        event.stopPropagation();
        onAdd();
      }}
      onKeyDown={onKey}
    >
      <MusicalNoteIcon aria-hidden="true" className="v3-bk-song-add-note" />
      <PlusIcon aria-hidden="true" />
      <span className="v3-bk-song-add-t">Song</span>
    </button>
  );
}
