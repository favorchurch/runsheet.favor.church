import type { DraftCellMark } from '@/v3/draft/model';
import { NARROW_MAX_WIDTH } from '@/v3/live-edit/useViewport';
import type { FieldEntry } from '@/v3/sync/fieldSync';

/** Under 900, or any touch screen: cells are 44 high and a focused cell brings up the cell bar (SPEC 13.5). */
export const TOUCH_KEYBOARD_QUERY = `(max-width: ${NARROW_MAX_WIDTH}px), (pointer: coarse)`;

/**
 * The save state the cell bar shows after the column name (SPEC 13.5): "Saving" while a value is on
 * its way, "On this device only" while it waits offline, "Not saved" for a failed, invalid or
 * conflicting value. A confirmed value shows nothing: an unconfirmed save never reads as saved.
 */
export function cellSaveLabel(entry: FieldEntry | undefined, offline: boolean): string {
  switch (entry?.state) {
    case 'pending':
    case 'saving':
      return offline ? 'On this device only' : 'Saving';
    case 'local':
      return 'On this device only';
    case 'failed':
    case 'invalid':
    case 'conflict':
      return 'Not saved';
    default:
      return '';
  }
}

/** The same note for a cell of a draft (runsheet 542), which sends nothing until Save. */
export function draftCellLabel(mark: DraftCellMark | undefined): { state: string; tone: 'pending' | 'bad' | null } {
  if (!mark) return { state: '', tone: null };
  return mark === 'changed' ? { state: 'Changed', tone: 'pending' } : { state: 'Not saved', tone: 'bad' };
}

/** pending: warm tint and a hollow dot. bad: red tint and "!". Never colour alone. */
export function cellMark(entry: FieldEntry | undefined): 'pending' | 'bad' | null {
  switch (entry?.state) {
    case 'pending':
    case 'saving':
    case 'local':
      return 'pending';
    case 'failed':
    case 'invalid':
    case 'conflict':
      return 'bad';
    default:
      return null;
  }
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
