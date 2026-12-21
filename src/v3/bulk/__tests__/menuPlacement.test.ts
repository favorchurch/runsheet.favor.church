import { MENU_GAP, MENU_MARGIN, MENU_MIN_HEIGHT, placeMenu, type Rect } from '../menu/placement';

/*
 * Issue 351 M3 (C23): the cell menu never covers its cell. Below it, else above it, else beside it, else in the
 * roomier of below and above with a scroll of its own.
 */

const VIEW = { width: 1440, height: 900 };
const MENU = { width: 228, height: 240 };
const cellAt = (top: number, left: number, height = 72, width = 260): Rect => ({ top, left, bottom: top + height, right: left + width });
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

  it('keeps a scrolling menu at least its least height, and inside the window sideways', () => {
    const phone = { width: 390, height: 300 };
    expect(placeMenu(cellAt(100, 10, 100, 370), { width: 228, height: 700 }, phone).maxHeight).toBe(MENU_MIN_HEIGHT);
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
});
