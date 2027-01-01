'use client';

import { MusicalNoteIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { currentServiceKeys, KeyPicker } from '@/v3/songs/key';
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
  /** Stored SONGKEYS value (read before the title; final review H2). */
  songKeys?: string;
  /** True when Rock has the SONGKEYS field, so the key control is offered to editors. */
  songKeysEnabled?: boolean;
  songs: readonly WorkspaceSong[];
  songItemId: number | null;
  readOnly: boolean;
  offline?: boolean;
  onOpen?: () => void;
  onKeyChange?: (nextKeys: string) => void;
  /** Optional "Also set for 4PM" control rendered right after the key picker. */
  afterKey?: ReactNode;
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
 * When songKeysEnabled is on, editors also get the key control beside the song (runsheet 251).
 */
export function SongLine({
  activityTitle,
  songKeys,
  songKeysEnabled = false,
  songs,
  songItemId,
  readOnly,
  offline = false,
  onOpen,
  onKeyChange,
  afterKey,
  add,
}: SongLineProps) {
  const shown = shownActivitySongs(songs, songItemId);
  if (shown.length === 0) {
    return readOnly || !add ? null : <AddSong activityTitle={activityTitle} {...add} />;
  }

  const current = currentServiceKeys({ songKeys, titleText: activityTitle });
  const hasPlayedKey = current.text.length > 0;
  const showKeyControl = songKeysEnabled && !readOnly && Boolean(onKeyChange) && songItemId !== null;

  return (
    <>
      {shown.map((song) => {
        const showOriginal = Boolean(song.key) && !hasPlayedKey;
        const content = (
          <>
            <MusicalNoteIcon aria-hidden="true" />
            <span className="v3-bk-song-t">{song.title}</span>
            {showOriginal ? (
              <>
                {' '}
                <span className="v3-bk-song-k">Original key {song.key}</span>
              </>
            ) : null}
          </>
        );
        const songNode = readOnly || !onOpen ? (
          <div className="v3-bk-song">
            {content}
            {!showKeyControl && current.source === 'stored' ? (
              <>
                {' '}
                <span className="v3-act-key">{current.text}</span>
              </>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            className="v3-bk-song"
            aria-label={'Change or remove song ' + song.title + (showOriginal ? ', Original key ' + song.key : '')}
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

        if (!showKeyControl || !onKeyChange) {
          return <div key={song.id}>{songNode}</div>;
        }

        return (
          <div key={song.id} className="v3-bk-song-row">
            {songNode}
            <KeyPicker
              songKeys={songKeys}
              activityTitle={activityTitle}
              originalKey={song.key}
              songTitle={song.title}
              disabled={offline}
              compact
              onChange={onKeyChange}
              after={afterKey}
            />
          </div>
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
      className="v3-bk-song-add"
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
