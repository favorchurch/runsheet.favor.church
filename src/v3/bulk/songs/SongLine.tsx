'use client';

import { InformationCircleIcon, MusicalNoteIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useId, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { songDetailsName } from '@/v3/actions/songDetails';
import type { SongRef } from '@/v3/actions/ServiceActions';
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
  /** Opens the song's details: from the song itself as the Table is read, from the small button beside it for editors. */
  onDetails?: ((song: SongRef) => void) | null;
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
 * Editors tap it to change or remove the song, and a small button beside it opens its details; in the Table as it is read
 * a tap on the song opens them. An activity with no song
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
  onDetails,
  onKeyChange,
  afterKey,
  add,
}: SongLineProps) {
  const ids = useId();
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
                <span id={`${ids}-original`} className="v3-bk-song-k">Original key {song.key}</span>
              </>
            ) : null}
          </>
        );
        const read = (
          <>
            {content}
            {!showKeyControl && current.source === 'stored' ? (
              <>
                {' '}
                <span id={`${ids}-key`} className="v3-act-key">
                  <span className="v3-vh">Key </span>
                  {current.text}
                </span>
              </>
            ) : null}
          </>
        );
        const described = showOriginal ? `${ids}-original` : current.source === 'stored' ? `${ids}-key` : undefined;
        const songNode = readOnly && onDetails ? (
          <button
            type="button"
            className="v3-bk-song v3-bk-song-info"
            aria-label={songDetailsName(song.title)}
            aria-describedby={described}
            onClick={() => onDetails({ ...song, activityTitle, songKeys })}
          >
            {read}
          </button>
        ) : readOnly || !onOpen ? (
          <div className="v3-bk-song">{read}</div>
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

        const editable = showKeyControl && Boolean(onKeyChange);
        const details = !readOnly && onOpen ? onDetails : null;
        if (!editable && !details) return <div key={song.id}>{songNode}</div>;

        return (
          <div key={song.id} className={details ? 'v3-bk-song-row v3-bk-song-row-i' : 'v3-bk-song-row'}>
            {songNode}
            {editable && onKeyChange ? (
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
            ) : null}
            {details ? (
              <button
                type="button"
                className="v3-bk-song-i"
                aria-label={songDetailsName(song.title)}
                title="Song details"
                onMouseDown={stop}
                onDoubleClick={stop}
                onClick={(event) => {
                  event.stopPropagation();
                  // Safari gives a pressed button no focus: the details give it back to what had it.
                  event.currentTarget.focus({ preventScroll: true });
                  details({ ...song, activityTitle, songKeys });
                }}
              >
                <InformationCircleIcon aria-hidden="true" />
              </button>
            ) : null}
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
