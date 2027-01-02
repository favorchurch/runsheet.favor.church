import type { DraftCellMark } from '@/v3/draft/model';
import type { DraftBarState } from '@/v3/draft/ui/words';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';

/** Under 900, or any touch screen: cells are 44 high and a focused cell brings up the cell bar (SPEC 13.5). */
export const TOUCH_KEYBOARD_QUERY = `(max-width: ${NARROW_MAX_WIDTH}px), (pointer: coarse)`;

/**
 * The note the cell bar shows after the column name (SPEC 13.5): a cell of the draft, which sends nothing until Save.
 * With the Save bar away under the keyboard (issue 757), a change that a Save failed to send, or that cannot be sent
 * offline, reads as not saved here.
 */
export function draftCellLabel(mark: DraftCellMark | undefined, save?: DraftBarState['kind']): { state: string; tone: 'pending' | 'bad' | null } {
  if (!mark) return { state: '', tone: null };
  return mark === 'changed' && save !== 'failed' && save !== 'offline' ? { state: 'Changed', tone: 'pending' } : { state: 'Not saved', tone: 'bad' };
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

/** Taller than a browser's address bar, and than the strip a tablet shows for a real keyboard. */
export const KEYBOARD_MIN_PX = 130;

/**
 * Whether an on-screen keyboard is up: the visual viewport covers less of the window than any browser bar would
 * leave. A pinch zoom shrinks the visual viewport too, by its scale, which is taken out, as is where it is panned to.
 */
export function keyboardOpen(view: { innerHeight: number; visualViewport?: { height: number; scale?: number } | null }): boolean {
  const vv = view.visualViewport;
  if (!vv) return false;
  return keyboardInset({ innerHeight: view.innerHeight, visualViewport: { height: vv.height * (vv.scale ?? 1), offsetTop: 0 } }) > KEYBOARD_MIN_PX;
}
