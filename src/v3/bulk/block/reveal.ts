/**
 * Brings a cell into view, clear of the headings (its own scroll margin) and of the pinned Activity column: a cell
 * wider than the room beside Activity shows its start, never hides it under Activity.
 */
export function revealCell(cell: Element, wrap: HTMLElement | null, pinned: HTMLElement | null | undefined): void {
  if (typeof cell.scrollIntoView !== 'function') return;
  cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (!pinned || !wrap || cell === pinned || cell.classList.contains('v3-bk-sticky')) return;
  const hidden = pinned.getBoundingClientRect().right - cell.getBoundingClientRect().left;
  if (hidden > 0) wrap.scrollLeft -= hidden;
}
