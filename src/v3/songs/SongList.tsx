'use client';

import { ChevronDownIcon, ChevronUpIcon, MusicalNoteIcon } from '@heroicons/react/24/outline';
import { Fragment, memo, type ReactNode } from 'react';
import { letterOf } from '@/lib/v3/songs/letters';
import type { LibrarySong, SongUsageSummary } from '@/lib/v3/songs/types';
import { formatDayMonth } from '@/v3/services/model';
import { toneOf } from '@/v3/services/filter/tone';
import { cx, EmptyValue } from '@/v3/ui';
import { inBands } from './Letters';
import { ARTISTS, type SongSort, type SongUsage } from './view';

export interface SongListProps {
  songs: LibrarySong[];
  /** Absent while it is read, and when it could not be read: those cells stay empty. */
  usage: SongUsage | undefined;
  selected: number | null;
  /** The sort the rows are in. */
  sort: SongSort;
  onSort: (sort: SongSort) => void;
  onOpen: (songId: number) => void;
  canEdit: boolean;
  /** Under 600: two-line rows in place of the table. */
  narrow: boolean;
  /** The list has letters beside it: each row says its own. */
  letters?: boolean;
  /** A heading over the rows of each letter. */
  bands?: boolean;
  year: number;
}

interface RowProps {
  song: LibrarySong;
  summary: SongUsageSummary | undefined;
  /** The numbers are in: a song without any was never sung. */
  counted: boolean;
  selected: boolean;
  onOpen: (songId: number) => void;
  canEdit: boolean;
  year: number;
  letter: string | undefined;
}

/** "Archived", or the title is in the library more than once. */
function Mark({ song, canEdit }: { song: LibrarySong; canEdit: boolean }) {
  const text = song.archived ? 'Archived' : canEdit && song.double ? 'Double' : null;
  return text ? <span className="sg-mark">{text}</span> : null;
}

/** The note that a song's line has in a runsheet too (bulk/songs/SongLine). Rico, 2 January 2027: before every song. */
const Note = <MusicalNoteIcon aria-hidden="true" className="sg-name-i" />;

const TableRow = memo(function TableRow({ song, summary, counted, selected, onOpen, canEdit, year, letter }: RowProps) {
  const last = summary?.last;
  const dash = (value: string | undefined, label: string) => value ?? <EmptyValue label={label} />;
  return (
    // The title button is the keyboard's way in; the row is a larger target for the pointer. The second press of a
    // double click that closed a song's window lands here: it opens nothing (a key press has detail 0).
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <tr className={cx(song.archived && 'sg-off')} data-letter={letter} aria-selected={selected || undefined} onClick={(event) => event.detail <= 1 && onOpen(song.id)}>
      <th scope="row">
        <div className="sg-name">
          {Note}
          <button
            type="button"
            className="sg-t"
            data-song-id={song.id}
            onClick={(event) => {
              event.stopPropagation();
              if (event.detail <= 1) onOpen(song.id);
            }}
          >
            {song.title}
          </button>
          <Mark song={song} canEdit={canEdit} />
          {song.performer ? <span className="sg-perf">{song.performer}</span> : null}
          <span className="sg-under">{song.artist ?? ''}</span>
        </div>
      </th>
      <td className="sg-c-artist">{dash(song.artist, ARTISTS.none)}</td>
      <td>{dash(song.key, 'No original key')}</td>
      <td>{dash(song.bpm, 'No BPM')}</td>
      <td className="sg-c-x">{dash(song.time, 'No time signature')}</td>
      <td className="sg-c-x">
        <span className="sg-themes">
          {song.themes.length ? (
            song.themes.map((theme) => (
              <span key={theme} className={cx('v3-pill', 'v3-tone-' + toneOf(theme))}>
                {theme}
              </span>
            ))
          ) : (
            <EmptyValue label="No themes" />
          )}
        </span>
      </td>
      <td className="sg-last">
        {!counted ? null : last ? (
          <>
            {formatDayMonth(last.date, year)}
            {last.campus ? <span className="v3-muted"> · {last.campus}</span> : null}
          </>
        ) : (
          <EmptyValue label="Not sung yet" />
        )}
      </td>
      <td className="sg-num">{!counted ? null : summary?.sung || <EmptyValue label="Not sung yet" />}</td>
    </tr>
  );
});

const PhoneRow = memo(function PhoneRow({ song, summary, counted, selected, onOpen, canEdit, year, letter }: RowProps) {
  const last = summary?.last;
  const meta = [song.performer, song.artist, song.key ? 'original ' + song.key : null, song.bpm ? song.bpm + ' BPM' : null].filter(Boolean).join(' · ');
  return (
    <li data-letter={letter}>
      <button type="button" className={cx('sg-row', song.archived && 'sg-off')} data-song-id={song.id} aria-current={selected || undefined} onClick={() => onOpen(song.id)}>
        <span className="sg-row-main sg-name">
          {Note}
          <span className="v3-row-t">
            {song.title}
            {song.archived ? null : <Mark song={song} canEdit={canEdit} />}
          </span>
          <span className="v3-row-m">{song.archived ? 'Archived' : meta || 'No details yet'}</span>
        </span>
        <span className="sg-row-end">
          {!counted ? null : last ? (
            <>
              <span>{formatDayMonth(last.date, year)}</span>
              <span className="v3-muted">{[last.campus, `${summary.sung}×`].filter(Boolean).join(' · ')}</span>
            </>
          ) : (
            <span className="v3-muted">Not sung</span>
          )}
        </span>
      </button>
    </li>
  );
});

/** The library: a table from 600, two-line rows under it (issue 669, A1). */
export function SongList({ songs, usage, selected, sort, onSort, onOpen, canEdit, narrow, letters = false, bands = false, year }: SongListProps) {
  const row = (song: LibrarySong) => ({
    key: song.id,
    song,
    summary: usage?.[song.id],
    counted: usage !== undefined,
    selected: selected === song.id,
    onOpen,
    canEdit,
    year,
    letter: letters ? letterOf(song.title) : undefined,
  });
  const parts = bands ? inBands(songs, (song) => letterOf(song.title)) : [{ key: '', letter: undefined, rows: songs }];

  if (narrow) {
    return (
      <div className="sg-rows">
        {parts.map(({ key, letter, rows }) => (
          <section className={cx(letter && 'sg-band')} key={key}>
            {letter ? <h2 className="sg-band-h">{letter}</h2> : null}
            <ul className={letter ? 'sg-band-rows' : 'v3-list'}>
              {rows.map((song) => (
                <PhoneRow {...row(song)} key={song.id} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  const head = (label: ReactNode, by?: SongSort, className?: string) => (
    <th scope="col" className={className} aria-sort={by && sort === by ? (by === 'az' ? 'ascending' : 'descending') : undefined}>
      {by ? (
        <button type="button" onClick={() => onSort(by)}>
          {label}
          {sort !== by ? null : by === 'az' ? (
            <ChevronUpIcon aria-hidden="true" className="sg-chev" />
          ) : (
            <ChevronDownIcon aria-hidden="true" className="sg-chev" />
          )}
        </button>
      ) : (
        label
      )}
    </th>
  );

  return (
    <div className="sg-tbl-wrap">
      <table className="sg-tbl">
        <thead>
          <tr>
            {head('Title', 'az')}
            {head('Songwriter', undefined, 'sg-c-artist')}
            {head('Original key')}
            {head('BPM')}
            {head('Time', undefined, 'sg-c-x')}
            {head('Themes', undefined, 'sg-c-x')}
            {head('Last sung', 'last')}
            {head('Sung', 'most', 'sg-num')}
          </tr>
        </thead>
        <tbody>
          {parts.map(({ key, letter, rows }) => (
            <Fragment key={key}>
              {letter ? (
                <tr className="sg-band-tr">
                  <th colSpan={8} scope="colgroup">
                    {letter}
                  </th>
                </tr>
              ) : null}
              {rows.map((song) => (
                <TableRow {...row(song)} key={song.id} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
