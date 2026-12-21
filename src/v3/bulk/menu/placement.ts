/** Room kept between the menu and its cell. */
export const MENU_GAP = 6;
/** Room kept between the menu and the window's edges. */
export const MENU_MARGIN = 8;
/** The shortest a scrolling menu is made beside its cell: the icon row and one list row with the panel's padding. */
export const MENU_MIN_HEIGHT = 80;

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
 * edge and stays inside the window: a scrolling menu is never taller than the room on its side. When neither side has
 * MENU_MIN_HEIGHT of room (a cell nearly as tall as the window), no placement can both show the menu and keep the cell
 * clear, so the menu stays in the window and may overlap the cell.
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
  if (Math.max(below, above) >= MENU_MIN_HEIGHT) {
    // A cell scrolled partly out of the window still keeps the menu inside it.
    if (below >= above) {
      const top = Math.max(MENU_MARGIN, cell.bottom + MENU_GAP);
      return { left, top, maxHeight: view.height - MENU_MARGIN - top };
    }
    const bottom = Math.min(view.height - MENU_MARGIN, cell.top - MENU_GAP);
    const maxHeight = bottom - MENU_MARGIN;
    return { left, top: bottom - Math.min(menu.height, maxHeight), maxHeight };
  }
  const maxHeight = Math.max(0, view.height - 2 * MENU_MARGIN);
  const top = Math.min(cell.bottom + MENU_GAP, view.height - MENU_MARGIN - Math.min(menu.height, maxHeight));
  return { left, top: Math.max(MENU_MARGIN, top), maxHeight };
}
