/**
 * Whether the workspace's right column (Key roles and Preacher notes, 1180 and up) is collapsed
 * (issue 330). A display choice kept on this device across reloads and services, like the rail and the
 * text size; open by default. <html data-ws-side="closed"> is set before paint by SIDE_PREF_BOOT, so a
 * collapsed column never flashes open; the CSS reads that attribute.
 */
export const SIDE_PREF_KEY = 'runsheet.workspaceSide.v1';
const COLLAPSED = 'collapsed';
const ATTR = 'data-ws-side';

export function isSideCollapsed(raw: string | null | undefined): boolean {
  return raw === COLLAPSED;
}

/** Runs before the page paints (inline in the V3 root, after the text size boot). */
export const SIDE_PREF_BOOT = `(function(){try{if(localStorage.getItem('${SIDE_PREF_KEY}')==='${COLLAPSED}')document.documentElement.setAttribute('${ATTR}','closed');}catch(e){}})();`;

export function applySideCollapsed(collapsed: boolean, root: HTMLElement = document.documentElement): void {
  if (collapsed) root.setAttribute(ATTR, 'closed');
  else root.removeAttribute(ATTR);
}
