/** Room kept between the menu and its cell. */
export const MENU_GAP = 6;
/** Room kept between the menu and the window's edges. */
export const MENU_MARGIN = 8;
/** The shortest a menu that scrolls is made. */
export const MENU_MIN_HEIGHT = 120;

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
}

/**
 * Where the cell menu goes (issue 351 M3, C23). It never covers its cell: below it, else above it, else beside it
 * (right, then left), else in the roomier of below and above with a scroll of its own. It starts at the cell's left
 * edge and stays inside the window.
 */
export function placeMenu(cell: Rect, menu: { width: number; height: number }, view: { width: number; height: number }): MenuPlace {
  const below = view.height - MENU_MARGIN - cell.bottom - MENU_GAP;
  const above = cell.top - MENU_GAP - MENU_MARGIN;
  const left = Math.max(MENU_MARGIN, Math.min(cell.left, view.width - menu.width - MENU_MARGIN));
  if (menu.height <= below) return { left, top: cell.bottom + MENU_GAP };
  if (menu.height <= above) return { left, top: cell.top - MENU_GAP - menu.height };
  const right = cell.right + MENU_GAP + menu.width <= view.width - MENU_MARGIN;
  if (right || cell.left - MENU_GAP - menu.width >= MENU_MARGIN) {
    return {
      left: right ? cell.right + MENU_GAP : cell.left - MENU_GAP - menu.width,
      top: Math.max(MENU_MARGIN, Math.min(cell.top, view.height - MENU_MARGIN - menu.height)),
    };
  }
  if (below >= above) return { left, top: cell.bottom + MENU_GAP, maxHeight: Math.max(MENU_MIN_HEIGHT, below) };
  const maxHeight = Math.max(MENU_MIN_HEIGHT, above);
  return { left, top: cell.top - MENU_GAP - Math.min(menu.height, maxHeight), maxHeight };
}
