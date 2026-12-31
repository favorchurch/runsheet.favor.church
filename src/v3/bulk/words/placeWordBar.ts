import { stickyBottom } from '../stickyTop';

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The table's room on screen. `seen` is where words start to show sideways: past what Activity, pinned, covers. */
export interface WordRoom extends Box {
  seen: number;
}

export interface WordPlace {
  top: number;
  left: number;
  /** The bar is below the words. */
  under: boolean;
}

/** Between the bar and the words. */
export const WORD_GAP = 8;

/**
 * Where the small bar goes (issue 671, F): above the words, or below them when the headings are in the way. It stays
 * inside the table's room and never covers the words, nor the cell's open link `field` under them. Null, so it hides,
 * when the words have left the room or are so tall that neither side has room for it.
 */
export function placeWordBar(words: Box, room: WordRoom, bar: { width: number; height: number }, field?: Box): WordPlace | null {
  if (words.bottom <= room.top || words.top >= room.bottom || words.right <= room.seen || words.left >= room.right) return null;
  let top = words.top - WORD_GAP - bar.height;
  const under = top < room.top;
  if (under) {
    top = Math.max(words.bottom, field?.bottom ?? 0) + WORD_GAP;
    if (top + bar.height > room.bottom) return null;
  }
  const centred = (words.left + words.right) / 2 - bar.width / 2;
  const left = Math.max(room.left + WORD_GAP, Math.min(centred, room.right - WORD_GAP - bar.width));
  return { top, left, under };
}

/** The table's room: under the column headings, above what is pinned over its bottom (`edge`), inside the window. */
export function wordRoom(wrap: HTMLElement, edge: number): WordRoom {
  const box = wrap.getBoundingClientRect();
  // Until the table is scrolled far enough for the headings to stick, they stand lower than what they will cover.
  const heading = wrap.querySelector('.v3-bk-grid thead th')?.getBoundingClientRect().bottom ?? 0;
  const pinned = wrap.querySelector('.v3-bk-grid:not([data-free]) thead th.v3-bk-sticky')?.getBoundingClientRect().right ?? 0;
  const left = Math.max(box.left, 0);
  return {
    top: Math.max(stickyBottom(wrap), heading, 0),
    bottom: Math.min(edge, window.innerHeight),
    left,
    right: Math.min(box.left + wrap.clientWidth, window.innerWidth),
    seen: Math.max(left, pinned),
  };
}
