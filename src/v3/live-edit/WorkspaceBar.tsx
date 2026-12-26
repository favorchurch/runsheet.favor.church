'use client';

import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUturnLeftIcon,
  ListBulletIcon,
  PencilSquareIcon,
  TableCellsIcon,
} from '@heroicons/react/24/outline';
import type { ReactNode, Ref } from 'react';
import { CompareToggles } from '@/v3/actions/CompareToggles';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import { Button, IconButton } from '@/v3/ui';

export type WorkspaceLayoutMode = 'timeline' | 'bulk';

/** The two views of a runsheet, each named in its button under the icon (issue 520). */
const VIEWS = [
  { id: 'timeline', name: 'Cards', Icon: ListBulletIcon },
  { id: 'bulk', name: 'Table', Icon: TableCellsIcon },
] as const;

/**
 * read: a planner reading a running service. edit: editing outside a running service. live-edit: editing a
 * running service. reorder: the reordering state (SPEC 14.5), in either of the two editing cases.
 */
/** 'view': a view-only person; only the view buttons (#305) and the compare toggles. */
export type WorkspaceBarState = 'read' | 'edit' | 'live-edit' | 'reorder' | 'view';

export const READ_FIRST_MESSAGE = 'Editing is off during the service';

/** What the bar shows and does while reordering (SPEC 14.5). */
export interface ReorderBarProps {
  /** Moves made in this state ("1 moved"). The count is left out under 420 px wide, where Undo shows there is one. */
  moved: number;
  /** Remote changes to the order, an insert or a delete, held until Done ("1 update waiting"). */
  waiting: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canUndo: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onUndo: () => void;
  onDone: () => void;
  /** Runsheet 542: the moves are a draft, ended by Cancel or Save in place of Done. */
  draft?: { onCancel: () => void; onSave: () => void; saving: boolean; canSave: boolean; failed: boolean };
  /** Done takes focus when reordering begins from a menu: the menu's button is gone. */
  doneRef?: Ref<HTMLButtonElement>;
}

export interface WorkspaceBarProps {
  state: WorkspaceBarState;
  /** Present while state is 'reorder'. */
  reorder?: ReorderBarProps;
  /** Other editors' initials. */
  presence?: ReactNode;
  layout: WorkspaceLayoutMode;
  /**
   * Issue 351 (B1, B2): Bulk edit's Undo, Redo and, while a text cell is open, its format tools. They lead the bar.
   * `formatting` is set while the format tools are there: under 900 they take the bar's width and the switch hides.
   */
  tools?: ReactNode;
  formatting?: boolean;
  /** Issue 351 (Z4, Z5): the table's zoom pill, and "Pin Activity" while Activity is out of view. Each shows only when it applies. */
  zoom?: ReactNode;
  /** Without it there are no view buttons. */
  onLayoutChange?: (layout: WorkspaceLayoutMode) => void;
  /**
   * Issue 303 (Rico's compare R4): the same-day toggles lead the bar ("10AM with [4PM]"); a pressed one
   * shows compare in place of the timeline. There is no separate Compare button.
   */
  compare?: CompareSet;
  onEdit: () => void;
  onFinish: () => void;
  /** Edit and Finish editing share one position; focus follows it across the swap. */
  toggleRef?: Ref<HTMLButtonElement>;
  /**
   * Issue 330: the right column's details toggle, the bar's last item at 1180 and up (after a divider).
   * Without it, or under 1180, there is none.
   */
  details?: ReactNode;
}

/**
 * The reading bar under 900 (SPEC 14.21 T4): it is not part of the fixed header. It sits directly
 * under it and scrolls away with the runsheet, so the header is one row while reading. At 900 and up
 * the header's own bar (above) carries Edit and this one is not shown. The two share a toggle ref
 * each: whichever is on screen takes focus.
 */
export function ReadingRow(props: Pick<WorkspaceBarProps, 'presence' | 'onEdit' | 'toggleRef'>) {
  return (
    <div className="v3-ws-reading" data-state="read">
      <ReadControls {...props} />
    </div>
  );
}

/** What reading shows wherever it sits: the message, other editors and Edit. */
function ReadControls({ presence, onEdit, toggleRef }: Pick<WorkspaceBarProps, 'presence' | 'onEdit' | 'toggleRef'>) {
  return (
    <>
      <span className="v3-wsbar-msg">{READ_FIRST_MESSAGE}</span>
      <span className="v3-wsbar-gap" />
      {presence}
      <Button ref={toggleRef} className="v3-wsbar-edit" icon={<PencilSquareIcon aria-hidden="true" className="v3-ic" />} onClick={onEdit}>
        Edit
      </Button>
    </>
  );
}

/**
 * The workspace bar (SPEC 13.3), the one place for workspace mode. Under 900 it is the second row
 * of the dark header while editing; at 900 and up it is the header's second bar (issue 330), 48 high
 * in every state, with the right column's details toggle at its end from 1180. Reading a running service under 900 moves to ReadingRow
 * (14.21 T4), so the header is not taller for it. Planners get it in full; view-only people get only the
 * view buttons ('view', #305). Issue 303: the same-day compare toggles lead it, and the Cards and Table
 * buttons are at its end; the row before them scrolls sideways rather than wrap.
 */
export function WorkspaceBar({ state, reorder, presence, layout, tools, formatting, zoom, onLayoutChange, compare, onEdit, onFinish, toggleRef, details }: WorkspaceBarProps) {
  if (state === 'reorder' && reorder) return <ReorderBar {...reorder} />;
  const end = details ? <DetailsSlot>{details}</DetailsSlot> : null;
  if (state === 'read') {
    return (
      <div className="v3-wsbar" data-state="read">
        <ReadControls presence={presence} onEdit={onEdit} toggleRef={toggleRef} />
        {end}
      </div>
    );
  }
  const toggles = compare && compare.toggles.length > 0 ? compare : null;
  const comparing = Boolean(compare?.active);
  // Only the details toggle: the bar is shown from 1180, where that toggle is (issue 330).
  const onlyDetails = !toggles && !onLayoutChange && !presence && !tools && (state === 'view' || state === 'edit');
  // A view button also leaves compare: while comparing neither is pressed.
  const pick = (next: WorkspaceLayoutMode) => {
    if (comparing) compare?.clear();
    onLayoutChange?.(next);
  };
  const views = onLayoutChange ? (
    <div className="v3-wsbar-lay" role="group" aria-label="View">
      {VIEWS.map(({ id, name, Icon }) => (
        <button key={id} type="button" className="v3-wsbar-li" aria-pressed={!comparing && layout === id} onClick={() => pick(id)}>
          <Icon aria-hidden="true" className="v3-ic" />
          <span>{name}</span>
        </button>
      ))}
    </div>
  ) : null;
  const parts = (
    <>
      {tools}
      {toggles ? <CompareToggles set={toggles} className="v3-wsbar-cmp" /> : null}
      <span className="v3-wsbar-gap" />
      {presence}
      {zoom}
    </>
  );
  return (
    <div
      className="v3-wsbar"
      data-state={state}
      data-compare={toggles ? '' : undefined}
      data-formatting={formatting || undefined}
      data-only-details={onlyDetails || undefined}
    >
      {/* With many services the toggles and presence scroll sideways in one row; the view buttons (issue
          520, #482), Finish editing and the details toggle stay outside that part, so they are always on screen. */}
      {toggles ? <div className="v3-wsbar-scroll">{parts}</div> : parts}
      {views}
      {end}
      {state === 'live-edit' ? (
        <Button ref={toggleRef} variant="primary" className="v3-wsbar-done" aria-label="Finish editing and return to reading" onClick={onFinish}>
          <span>
            Finish<span className="v3-wsbar-long"> editing</span>
          </span>
        </Button>
      ) : null}
    </div>
  );
}

/** The divider and the details toggle at the bar's end (issue 330); the stylesheet shows them from 1180. */
function DetailsSlot({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="v3-wsbar-div" aria-hidden="true" />
      {children}
    </>
  );
}

const updatesWaiting = (count: number) => (count === 1 ? '1 update waiting' : `${count} updates waiting`);

/**
 * The reordering bar (SPEC 14.5): "Reordering", the count moved, Move up, Move down, Undo and Done, in
 * the same fixed height as every other state of the bar. Move up and Move down act on the selected row.
 */
function ReorderBar({ moved, waiting, canMoveUp, canMoveDown, canUndo, onMoveUp, onMoveDown, onUndo, onDone, draft, doneRef }: ReorderBarProps) {
  return (
    <div className="v3-wsbar" data-state="reorder" data-draft={draft ? '' : undefined}>
      <span className="v3-wsbar-title">
        <b>Reordering</b>
        {moved > 0 ? <span className="v3-wsbar-count"> · {moved} moved</span> : null}
        {waiting > 0 ? (
          <span className="v3-wsbar-wait">
            <span className="v3-wsbar-dot" aria-hidden="true">
              {' '}
              ·{' '}
            </span>
            {updatesWaiting(waiting)}
          </span>
        ) : null}
      </span>
      <span className="v3-wsbar-gap" />
      <IconButton className="v3-wsbar-ic" label="Move up" icon={<ArrowUpIcon aria-hidden="true" className="v3-ic" />} disabled={!canMoveUp} onClick={onMoveUp} />
      <IconButton className="v3-wsbar-ic" label="Move down" icon={<ArrowDownIcon aria-hidden="true" className="v3-ic" />} disabled={!canMoveDown} onClick={onMoveDown} />
      <IconButton className="v3-wsbar-ic" label="Undo" icon={<ArrowUturnLeftIcon aria-hidden="true" className="v3-ic" />} disabled={!canUndo} onClick={onUndo} />
      {draft ? (
        <>
          <Button className="v3-wsbar-done v3-wsbar-cancel" disabled={draft.saving} onClick={draft.onCancel}>
            Cancel
          </Button>
          <Button ref={doneRef} variant="primary" className="v3-wsbar-done" busy={draft.saving} busyLabel="Saving" disabled={!draft.canSave} onClick={draft.onSave}>
            {draft.failed ? 'Try again' : 'Save'}
          </Button>
        </>
      ) : (
        <Button ref={doneRef} variant="primary" className="v3-wsbar-done" onClick={onDone}>
          Done
        </Button>
      )}
    </div>
  );
}
