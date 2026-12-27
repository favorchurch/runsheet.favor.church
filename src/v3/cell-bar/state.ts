import type { DraftCellMark } from '@/v3/draft/model';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';

/** Under 900, or any touch screen: cells are 44 high and a focused cell brings up the cell bar (SPEC 13.5). */
export const TOUCH_KEYBOARD_QUERY = `(max-width: ${NARROW_MAX_WIDTH}px), (pointer: coarse)`;

/** The note the cell bar shows after the column name (SPEC 13.5): a cell of the draft, which sends nothing until Save. */
export function draftCellLabel(mark: DraftCellMark | undefined): { state: string; tone: 'pending' | 'bad' | null } {
  if (!mark) return { state: '', tone: null };
  return mark === 'changed' ? { state: 'Changed', tone: 'pending' } : { state: 'Not saved', tone: 'bad' };
}

/**
 * How far the on-screen keyboard covers the layout viewport from the bottom, read from the browser's
 * visual viewport (the cell bar sits on top of it). Zero without a visual viewport.
 */
export function keyboardInset(view: { innerHeight: number; visualViewport?: { height: number; offsetTop: number } | null }): number {
  const vv = view.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(view.innerHeight - vv.height - vv.offsetTop));
}
