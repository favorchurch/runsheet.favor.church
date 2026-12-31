'use client';

import type { MoveDirection } from '@/lib/v3/plan/types';

/** The marks a draft puts on the grid and on Cards (issue 542). Never colour alone: a shape or a word too. */

export type CellMark = 'changed' | 'review' | 'bad';
export type RowMark = 'new' | 'moved' | 'deleted' | 'draft';

/** For a grid cell (td or th): fill and a corner mark. */
export const CELL_MARK_CLASS: Record<CellMark, string> = {
  changed: 'v3-dm-changed',
  review: 'v3-dm-review',
  bad: 'v3-dm-bad',
};

/** For a grid row (tr), or with `draft` for the dashed row in Cards. A RowTag goes with it. */
export const ROW_MARK_CLASS: Record<RowMark, string> = {
  new: 'v3-dm-new',
  moved: 'v3-dm-moved',
  deleted: 'v3-dm-deleted',
  draft: 'v3-dm-draft',
};

/** The words inside a marked cell: "Paolo saved 6 min", "Not saved", or "Changed" for a screen reader only. */
export function CellNote(props: { mark: 'changed' | 'bad' } | { mark: 'review'; name: string; value: string }) {
  if (props.mark !== 'review') {
    return props.mark === 'changed' ? <span className="v3-vh">Changed</span> : <span className="v3-dm-note">Not saved</span>;
  }
  const first = props.name.trim().split(/\s+/)[0] || 'Someone';
  return (
    <span className="v3-dm-note v3-dm-note-review">
      {first} saved {props.value}
    </span>
  );
}

export type RowTagProps =
  | { kind: 'new' }
  | { kind: 'moved'; direction: MoveDirection; places: number }
  | { kind: 'deleted'; onRestore: () => void }
  | { kind: 'draft' };

/** "New", "Moved up 1", "Deleted · Restore", "Draft not saved", the first word bold. */
export function RowTag(props: RowTagProps) {
  return (
    <span className="v3-dm-tag">
      {props.kind === 'new' ? <b>New</b> : null}
      {props.kind === 'moved' ? (
        <>
          <b>Moved</b> {props.direction} {props.places}
        </>
      ) : null}
      {props.kind === 'draft' ? (
        <>
          <b>Draft</b> not saved
        </>
      ) : null}
      {props.kind === 'deleted' ? (
        <>
          <b>Deleted</b> ·{' '}
          <button type="button" className="v3-dm-restore" onClick={props.onRestore}>
            Restore
          </button>
        </>
      ) : null}
    </span>
  );
}
