import { MENU_GAP, MENU_MARGIN, MENU_MIN_HEIGHT, MENU_ROW_HEIGHT, placeMenu, type Rect } from '../menu/placement';

/*
 * Issue 351 M3 (C23): the cell menu never covers its cell. Below it, else above it, else beside it, else in the
 * roomier of below and above with a scroll of its own.
 */

const VIEW = { width: 1440, height: 900 };
const MENU = { width: 228, height: 240 };
const cellAt = (top: number, left: number, height = 72, width = 260): Rect => ({ top, left, bottom: top + height, right: left + width });
/** Overlap of the menu's box with the cell, a menu with no height included. */
const intersects = (cell: Rect, place: { top: number; left: number; maxHeight?: number }, menu = MENU) => {
  const height = Math.min(menu.height, place.maxHeight ?? Infinity);
  return place.top < cell.bottom && place.top + height > cell.top && place.left < cell.right && place.left + menu.width > cell.left;
};
const covers = (cell: Rect, place: { top: number; left: number; maxHeight?: number }, menu = MENU) => {
  const height = Math.min(menu.height, place.maxHeight ?? Infinity);
  return !(place.top + height <= cell.top || place.top >= cell.bottom || place.left + menu.width <= cell.left || place.left >= cell.right);
};

describe('M3 the cell menu never covers its cell', () => {
  it('opens below the cell, at its left edge, when it fits there', () => {
    const cell = cellAt(310, 708);
    expect(placeMenu(cell, MENU, VIEW)).toEqual({ top: cell.bottom + MENU_GAP, left: 708 });
  });

  it('opens above when there is no room below', () => {
    const cell = cellAt(700, 708);
    const place = placeMenu(cell, MENU, VIEW);
    expect(place).toEqual({ top: cell.top - MENU_GAP - MENU.height, left: 708 });
    expect(covers(cell, place)).toBe(false);
  });

  it('opens beside the cell (right, else left) when it fits neither below nor above', () => {
    const tall = { width: 228, height: 600 };
    const right = placeMenu(cellAt(300, 400), tall, VIEW);
    expect(right.left).toBe(400 + 260 + MENU_GAP);
    expect(right.maxHeight).toBeUndefined();
    expect(covers(cellAt(300, 400), right, tall)).toBe(false);
    const left = placeMenu(cellAt(300, 1100, 72, 330), tall, VIEW);
    expect(left.left).toBe(1100 - MENU_GAP - tall.width);
    expect(covers(cellAt(300, 1100, 72, 330), left, tall)).toBe(false);
  });

  it('scrolls in the roomier of below and above when it fits nowhere whole', () => {
    const phone = { width: 390, height: 844 };
    const tall = { width: 228, height: 700 };
    const high = cellAt(200, 10, 72, 370);
    const below = placeMenu(high, tall, phone);
    expect(below).toEqual({ top: high.bottom + MENU_GAP, left: 10, maxHeight: phone.height - MENU_MARGIN - high.bottom - MENU_GAP });
    expect(covers(high, below, tall)).toBe(false);
    const low = cellAt(600, 10, 72, 370);
    const above = placeMenu(low, tall, phone);
    expect(above.maxHeight).toBe(low.top - MENU_GAP - MENU_MARGIN);
    expect(above.top + Math.min(tall.height, above.maxHeight!)).toBe(low.top - MENU_GAP);
    expect(covers(low, above, tall)).toBe(false);
  });

  it('keeps a scrolling menu inside the window when little room is left on either side', () => {
    const phone = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    const place = placeMenu(cellAt(100, 10, 100, 370), tall, phone);
    expect(place.maxHeight).toBe(300 - MENU_MARGIN - 200 - MENU_GAP);
    expect(place.top).toBeGreaterThanOrEqual(MENU_MARGIN);
    expect(place.top + Math.min(tall.height, place.maxHeight!)).toBeLessThanOrEqual(phone.height - MENU_MARGIN);
  });

  it('goes to the roomier side, below on a tie', () => {
    const view = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    expect(placeMenu(cellAt(100, 10, 100, 370), tall, view).top).toBe(200 + MENU_GAP);
    const above = placeMenu(cellAt(101, 10, 100, 370), tall, view);
    expect(above.maxHeight).toBe(101 - MENU_GAP - MENU_MARGIN);
    expect(above.top + Math.min(tall.height, above.maxHeight!)).toBe(101 - MENU_GAP);
  });

  it('asks to scroll a very tall cell to make room, and then keeps clear of it inside the window', () => {
    const view = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    const shift = (cell: Rect, by: number) => ({ ...cell, top: cell.top - by, bottom: cell.bottom - by });
    for (const cell of [cellAt(5, 10, 290, 370), cellAt(-50, 10, 450, 370), cellAt(20, 10, 260, 370)]) {
      const place = placeMenu(cell, tall, view);
      expect(place.scroll).toBeDefined();
      // Clear of the cell also when the page cannot scroll, and inside the window when either side has room.
      expect(intersects(cell, place, tall)).toBe(false);
      if (place.maxHeight! > 0) {
        expect(place.top).toBeGreaterThanOrEqual(MENU_MARGIN);
        expect(place.top + place.maxHeight!).toBeLessThanOrEqual(view.height - MENU_MARGIN);
      }
      for (const moved of [shift(cell, place.scroll!.below), shift(cell, -place.scroll!.above)]) {
        const after = placeMenu(moved, tall, view);
        expect(after.scroll).toBeUndefined();
        expect(after.maxHeight).toBeGreaterThanOrEqual(MENU_MIN_HEIGHT);
        expect(covers(moved, after, tall)).toBe(false);
        expect(after.top).toBeGreaterThanOrEqual(MENU_MARGIN);
        expect(after.top + Math.min(tall.height, after.maxHeight!)).toBeLessThanOrEqual(view.height - MENU_MARGIN);
      }
    }
  });

  it('without a scroll, squeezes in beside the cell in the roomier side, under one row too, never over it', () => {
    const view = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    // 56px below (300 - 8 - 230 - 6): fewer than MENU_MIN_HEIGHT, at least a row.
    const some = cellAt(5, 10, 225, 370);
    expect(placeMenu(some, tall, view)).toMatchObject({ top: 236, maxHeight: 56 });
    expect(intersects(some, placeMenu(some, tall, view), tall)).toBe(false);
    // 16px below and none above: under one row, still beside the cell.
    const less = cellAt(5, 10, 265, 370);
    const place = placeMenu(less, tall, view);
    expect(place).toMatchObject({ top: 276, maxHeight: 16 });
    expect(place.maxHeight).toBeLessThan(MENU_ROW_HEIGHT);
    expect(intersects(less, place, tall)).toBe(false);
    // What it asks for is MENU_MIN_HEIGHT of room; one row is that less the difference.
    expect(place.scroll!.below - (MENU_MIN_HEIGHT - MENU_ROW_HEIGHT)).toBe(MENU_ROW_HEIGHT - 16);
  });

  it('above its cell, gives the menu\'s bottom edge so its padding grows away from the cell', () => {
    const view = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    // 26px above (40 - 6 - 8), none below.
    const place = placeMenu(cellAt(40, 10, 258, 370), tall, view);
    expect(place).toMatchObject({ end: 40 - MENU_GAP, maxHeight: 26 });
    // Room less than the panel's own padding: its bottom edge still stays off the cell.
    expect(placeMenu(cellAt(15, 10, 283, 370), tall, view)).toMatchObject({ end: 15 - MENU_GAP, maxHeight: 1 });
  });

  it('goes no higher than where what sticks at the top of the table ends (issue 520, A5)', () => {
    const view = { width: 390, height: 500, top: 100 };
    // Above fits under the window's top but not under the ceiling: beside the cell, at the ceiling.
    expect(placeMenu(cellAt(40, 10, 230, 100), MENU, view).top).toBe(100);
    expect(placeMenu(cellAt(300, 10, 190, 100), MENU, view).top).toBe(252);
    // Below a cell that is behind the headings: under the ceiling.
    expect(placeMenu(cellAt(20, 10, 40, 370), MENU, view).top).toBe(100);
    // Above, in a scroll of its own, it stops at the ceiling.
    const tall = { width: 228, height: 700 };
    expect(placeMenu(cellAt(300, 10, 190, 370), tall, view)).toMatchObject({ top: 100, maxHeight: 194, end: 294 });
    // Beside, and taller than the room under the ceiling, it scrolls inside that room.
    expect(placeMenu(cellAt(120, 10, 72, 100), tall, view)).toMatchObject({ top: 100, maxHeight: 392 });
  });

  it('keeps the menu inside the window sideways', () => {
    expect(placeMenu(cellAt(310, 368, 72, 260), MENU, { width: 390, height: 844 }).left).toBe(390 - MENU.width - MENU_MARGIN);
  });

  it('never covers the cell, wherever the cell is', () => {
    for (let top = -40; top < 900; top += 37) {
      for (let left = -100; left < 1440; left += 131) {
        const cell = cellAt(top, left);
        expect(covers(cell, placeMenu(cell, MENU, VIEW))).toBe(false);
      }
    }
  });

  it('keeps a scrolling menu inside the window, wherever the cell is on a short screen', () => {
    const view = { width: 390, height: 300 };
    const tall = { width: 228, height: 700 };
    for (let cellHeight = 20; cellHeight <= view.height + 100; cellHeight += 20) {
      for (let top = -cellHeight; top <= view.height; top += 10) {
        const cell = cellAt(top, 10, cellHeight, 370);
        const place = placeMenu(cell, tall, view);
        const height = Math.min(tall.height, place.maxHeight ?? Infinity);
        if (height > 0) {
          expect(place.top).toBeGreaterThanOrEqual(MENU_MARGIN);
          expect(place.top + height).toBeLessThanOrEqual(view.height - MENU_MARGIN);
        }
        const room = Math.max(view.height - MENU_MARGIN - cell.bottom - MENU_GAP, cell.top - MENU_GAP - MENU_MARGIN);
        expect(intersects(cell, place, tall)).toBe(false);
        if (room >= MENU_MIN_HEIGHT) {
          expect(place.maxHeight).toBeGreaterThanOrEqual(MENU_MIN_HEIGHT);
          expect(covers(cell, place, tall)).toBe(false);
        } else {
          expect(place.scroll!.below).toBeGreaterThan(0);
          expect(place.scroll!.above).toBeGreaterThan(0);
          const moved = { ...cell, top: cell.top - place.scroll!.below, bottom: cell.bottom - place.scroll!.below };
          expect(covers(moved, placeMenu(moved, tall, view), tall)).toBe(false);
        }
      }
    }
  });
});

describe('placeMenu over a bar at the foot of the table (runsheet 756)', () => {
  const size = { width: 228, height: 300 };
  /** The Save bar's top is at 700: nothing of the menu goes under it. */
  const view = { width: 390, height: 700, top: 100 };
  const bottomOf = (place: ReturnType<typeof placeMenu>, height: number) => place.end ?? place.top + Math.min(height, place.maxHeight ?? height);

  it.each([
    ['a low cell', cellAt(640, 10, 44, 120)],
    ['a high cell', cellAt(120, 10, 44, 120)],
    ['a cell under the bar', cellAt(760, 10, 44, 120)],
  ])('stays above it beside %s', (_name, cell) => {
    const place = placeMenu(cell, size, view);
    expect(bottomOf(place, size.height)).toBeLessThanOrEqual(view.height - MENU_MARGIN);
    expect(place.top).toBeGreaterThanOrEqual(view.top);
  });

  it('scrolls inside itself when taller than both sides, never past the bar and never over the cell', () => {
    const tall = { width: 228, height: 900 };
    const cell = cellAt(400, 10, 44, 370);
    const place = placeMenu(cell, tall, view);
    expect(place.maxHeight).toBeLessThan(tall.height);
    expect(bottomOf(place, tall.height)).toBeLessThanOrEqual(view.height - MENU_MARGIN);
    expect(bottomOf(place, tall.height) <= cell.top || place.top >= cell.bottom).toBe(true);
  });

  it('scrolls inside the room beside a cell that has a side free', () => {
    const tall = { width: 228, height: 900 };
    const place = placeMenu(cellAt(400, 10, 44, 100), tall, { width: 1440, height: 700 });
    expect(place.maxHeight).toBe(700 - 2 * MENU_MARGIN);
  });
});
