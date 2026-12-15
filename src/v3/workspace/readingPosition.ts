/** Where the reader is: the first activity still visible under the sticky header, and its top. */
export interface ReadingAnchor {
  id: number;
  top: number;
}

/**
 * Finds the first activity whose bottom edge is below `topEdge` (the sticky header's bottom), so
 * a view switch can keep it where it was. Rows are given in timeline order.
 */
export function captureReadingAnchor(
  rows: ReadonlyArray<{ id: number; el: Element | null | undefined }>,
  topEdge: number,
): ReadingAnchor | null {
  for (const { id, el } of rows) {
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.bottom > topEdge) return { id, top: rect.top };
  }
  return null;
}

/**
 * Scrolls by however far the anchored activity moved, so it reads at the same place after rows
 * above it changed height (team views make rows shorter or taller). Returns the distance scrolled.
 */
export function restoreReadingAnchor(
  anchor: ReadingAnchor | null,
  el: Element | null | undefined,
  scrollBy: (dy: number) => void,
): number {
  if (!anchor || !el) return 0;
  const delta = Math.round(el.getBoundingClientRect().top - anchor.top);
  if (delta !== 0) scrollBy(delta);
  return delta;
}
