/** Room kept between the menu and its cell. */
export const MENU_GAP = 6;
/** Room kept between the menu and the window's edges. */
export const MENU_MARGIN = 8;
/** The shortest a scrolling menu is made beside its cell: the icon row and one list row with the panel's padding. */
export const MENU_MIN_HEIGHT = 80;
/** One menu row with the panel's padding: the least a menu squeezed beside its cell is scrolled to have. */
export const MENU_ROW_HEIGHT = 44;

export interface Rect {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface MenuPlace {
  top: number;
  left: number;
  /** Set when the menu fits on neither side of its cell: it scrolls inside this height. */
  maxHeight?: number;
  /**
   * Set when neither side of the cell has MENU_MIN_HEIGHT of room: how far the cell must move up to make that room
   * below it, or down to make it above it. Without that scroll the menu still keeps clear of the cell, in the little
   * room of the roomier side.
   */
  scroll?: { below: number; above: number };
  /**
   * Set when the menu sits above its cell with a height of its own: where its bottom edge goes. Drawn from there, its
   * padding and border grow away from the cell, also when the room is less than they take.
   */
  end?: number;
}

/**
 * Where the cell menu goes (issue 351 M3, C23). It never covers its cell: below it, else above it, else beside it
 * (right, then left), else in the roomier of below and above with a scroll of its own. It starts at the cell's left
 * edge and stays inside the window: a scrolling menu is never taller than the room on its side. When neither side has
 * MENU_MIN_HEIGHT of room (a cell nearly as tall as the window), it asks for the cell to be scrolled to make that room.
 * `view.top` is where what sticks at the top of the table ends (issue 520): the menu goes no higher. `view.height` is
 * where the table's room ends: the window's foot, or the top of a bar lying there (runsheet 756). The menu goes no
 * lower, also beside or above a cell that is under that bar.
 */
export function placeMenu(cell: Rect, menu: { width: number; height: number }, view: { width: number; height: number; top?: number }): MenuPlace {
  const ceiling = Math.max(MENU_MARGIN, view.top ?? 0);
  const under = Math.max(ceiling, cell.bottom + MENU_GAP);
  const below = view.height - MENU_MARGIN - under;
  const bottom = Math.min(view.height - MENU_MARGIN, cell.top - MENU_GAP);
  const above = bottom - ceiling;
  const left = Math.max(MENU_MARGIN, Math.min(cell.left, view.width - menu.width - MENU_MARGIN));
  if (menu.height <= below) return { left, top: under };
  if (menu.height <= above) return { left, top: bottom - menu.height };
  const right = cell.right + MENU_GAP + menu.width <= view.width - MENU_MARGIN;
  if (right || cell.left - MENU_GAP - menu.width >= MENU_MARGIN) {
    // Taller than the room under the ceiling, it scrolls inside that room.
    const room = view.height - MENU_MARGIN - ceiling;
    return {
      left: right ? cell.right + MENU_GAP : cell.left - MENU_GAP - menu.width,
      top: Math.max(ceiling, Math.min(cell.top, view.height - MENU_MARGIN - menu.height)),
      ...(menu.height > room ? { maxHeight: Math.max(0, room) } : {}),
    };
  }
  const scroll = Math.max(below, above) < MENU_MIN_HEIGHT ? { scroll: { below: MENU_MIN_HEIGHT - below, above: MENU_MIN_HEIGHT - above } } : {};
  // A cell scrolled partly out of the window still keeps the menu inside it. A side with no room at all gives the
  // menu no height, just past the cell: never over it.
  if (below >= above) return { left, top: under, maxHeight: Math.max(0, below), ...scroll };
  const maxHeight = Math.max(0, above);
  return { left, top: bottom - Math.min(menu.height, maxHeight), end: bottom, maxHeight, ...scroll };
}
