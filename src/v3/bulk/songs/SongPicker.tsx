'use client';

import { MusicalNoteIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { SearchPopover } from '@/v3/editor/SearchPopover';
import type { EditorServices } from '@/v3/editor/types';
import { KeyPicker } from '@/v3/songs/key';
import { IconButton } from '@/v3/ui';
import { useSheetDrag } from '@/v3/ui/sheetDrag';
import { isWideViewport } from '@/v3/ui/uiMotion';
import { stickyBottom } from '../stickyTop';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { SONGS_OFFLINE_NOTE, shownActivitySongs } from './SongLine';

/** Marks the song picker so the grid treats focus inside it as part of the table's overlay. */
export const SONG_PICKER_ATTR = 'data-bulk-song';
const CELL_GAP = 4;
const EDGE = 12;
const HEADER_ROOM = 72;

const isSheet = () => !isWideViewport();

export interface SongPickerProps {
  activityName: string;
  songs: readonly WorkspaceSong[];
  songItemId: number | null;
  songKeys?: string;
  songKeysEnabled?: boolean;
  onKeyChange?: (nextKeys: string) => void;
  afterKey?: ReactNode;
  search?: EditorServices['searchSongs'];
  offline: boolean;
  /** The activity cell the popover anchors to. */
  cell: () => HTMLElement | null;
  /** The grid's scrolling frame: a sheet keeps the cell above it. */
  frame: () => HTMLElement | null;
  /** Where the picker is drawn: inside the app's own styles. */
  host: HTMLElement;
  /** The keyboard's height over the screen, so a sheet or popover sits above it. */
  inset: number;
  onPick: (song: WorkspaceSong) => void;
  onRemove: () => void;
  /** Escape, a click outside, or the sheet dragged away. */
  onClose: (refocus: boolean) => void;
}

/**
 * Song picker for Bulk edit (issue 351 R2): anchored popover from 600px up, bottom sheet on phones.
 * Shows the current song (with a Remove button) if one is attached, plus the library search box.
 * Picking or removing a song saves to SONG_FIELD_KEY and closes the picker.
 */
export function SongPicker({
  activityName,
  songs,
  songItemId,
  songKeys,
  songKeysEnabled = false,
  onKeyChange,
  afterKey,
  search,
  offline,
  cell,
  frame,
  host,
  inset,
  onPick,
  onRemove,
  onClose,
}: SongPickerProps) {
  const panelRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLElement>(null);
  const dismissed = useRef(false);
  const found = useRef(new Map<string, WorkspaceSong>());
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const drag = useSheetDrag({
    open: true,
    enabled: isSheet,
    panelRef,
    scrimRef,
    onDismiss: () => onCloseRef.current(true),
    dismissedRef: dismissed,
  });

  const locate = () => {
    const panel = panelRef.current;
    const anchor = cell();
    if (!panel || !anchor) return;
    const room = window.innerHeight - inset;
    const a = anchor.getBoundingClientRect();
    const scroller = frame();
    if (isSheet()) {
      panel.style.bottom = inset ? inset + 'px' : '';
      // Never so far that the cell goes under what sticks at the top of the table.
      const over = scroller ? Math.min(a.bottom + 8 - (room - panel.offsetHeight), a.top - stickyBottom(scroller)) : 0;
      if (over > 0 && scroller) scroller.scrollTop += over;
      return;
    }
    panel.style.bottom = '';
    const bounds = scroller?.getBoundingClientRect();
    // The popover keeps off the app's header and off what sticks at the top of the table (issue 520).
    const ceiling = Math.max(HEADER_ROOM, scroller ? stickyBottom(scroller) : 0);
    const height = panel.offsetHeight;
    const below = a.bottom + CELL_GAP;
    const above = a.top - height - CELL_GAP;
    panel.style.left = Math.max((bounds?.left ?? 0) + 8, Math.min(a.left, window.innerWidth - panel.offsetWidth - EDGE)) + 'px';
    panel.style.top = (below + height + 8 <= room ? below : above >= ceiling ? above : Math.max(ceiling, room - height - 8)) + 'px';
  };
  const locateRef = useRef(locate);
  locateRef.current = locate;

  useLayoutEffect(() => {
    locateRef.current();
    const again = () => locateRef.current();
    const scroller = frame();
    window.addEventListener('resize', again);
    scroller?.addEventListener('scroll', again, { passive: true });
    const observer = typeof ResizeObserver === 'function' && panelRef.current ? new ResizeObserver(again) : null;
    if (observer && panelRef.current) observer.observe(panelRef.current);
    return () => {
      window.removeEventListener('resize', again);
      scroller?.removeEventListener('scroll', again);
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => locateRef.current(), [inset]);

  const canSearch = Boolean(search) && !offline;
  useEffect(() => {
    if (!canSearch) panelRef.current?.focus({ preventScroll: true });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest) return;
      if (panelRef.current?.contains(target) || target.closest('[' + SHARED_BAR_ATTR + '], .tc-pop, [data-song-key-dialog]')) return;
      onCloseRef.current(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  const onPanelKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose(true);
    }
  };

  const shown = shownActivitySongs(songs, songItemId);

  return createPortal(
    <section
      ref={panelRef}
      className="v3-bk-people v3-bk-song-pop"
      role="dialog"
      aria-label={'Song, ' + activityName}
      tabIndex={-1}
      {...{ [SONG_PICKER_ATTR]: '' }}
      onKeyDown={onPanelKeyDown}
    >
      <i className="v3-bk-grab" aria-hidden="true" {...drag} />
      <div className="v3-bk-prole">
        <div className="v3-lab">
          <span>Song</span>
          {offline ? <span className="v3-small v3-muted">Offline</span> : null}
        </div>
        {shown.length > 0 ? (
          <ul className="v3-ws-songs v3-ed-songs">
            {shown.map((song) => (
              <li key={song.id}>
                {canSearch ? (
                  <button
                    type="button"
                    className="v3-ws-song v3-ed-song-btn"
                    aria-label={'Change song ' + song.title}
                    onClick={() => panelRef.current?.querySelector<HTMLInputElement>('input[type="search"], input[placeholder="Search by title"]')?.focus()}
                  >
                    <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
                    <span className="v3-ws-trunc">{song.title}</span>
                    {song.key ? <span className="v3-ws-meta">Original key {song.key}</span> : null}
                  </button>
                ) : (
                  <span className="v3-ws-song">
                    <MusicalNoteIcon aria-hidden="true" className="v3-ic" />
                    <span className="v3-ws-trunc">{song.title}</span>
                    {song.key ? <span className="v3-ws-meta">Original key {song.key}</span> : null}
                  </span>
                )}
                {songKeysEnabled && onKeyChange && songItemId !== null ? (
                  <KeyPicker
                    songKeys={songKeys}
                    activityTitle={activityName}
                    originalKey={song.key}
                    songTitle={song.title}
                    disabled={offline}
                    onChange={onKeyChange}
                    after={afterKey}
                  />
                ) : null}
                <IconButton
                  label={'Remove ' + song.title}
                  icon={<XMarkIcon aria-hidden="true" className="v3-ic" />}
                  className="v3-btn-quiet"
                  disabled={offline}
                  onClick={() => {
                    onRemove();
                    onClose(true);
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {canSearch && search ? (
          <SearchPopover
            label="Search the song library"
            placeholder="Search by title"
            opener={panelRef}
            minChars={0}
            enterPicks
            search={async (query) =>
              (await search(query)).map((song) => {
                found.current.set(String(song.id), song);
                return { id: String(song.id), label: song.title, meta: song.key ? 'Original key ' + song.key : undefined };
              })
            }
            onClose={() => onClose(true)}
            onPick={(option) => {
              const picked = found.current.get(option.id);
              if (picked) onPick(picked);
              onClose(true);
            }}
          />
        ) : offline ? (
          <p className="v3-small v3-muted v3-bk-off">{SONGS_OFFLINE_NOTE}</p>
        ) : null}
      </div>
    </section>,
    host,
  );
}
