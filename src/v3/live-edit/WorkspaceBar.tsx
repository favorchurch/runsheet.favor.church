'use client';

import { ListBulletIcon, PencilSquareIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import type { ReactNode, Ref } from 'react';
import { Button, SegmentedSwitch } from '@/v3/ui';

export type WorkspaceLayoutMode = 'timeline' | 'bulk';

/** read: a planner reading a running service. edit: editing outside a running service. live-edit: editing a running service. */
export type WorkspaceBarState = 'read' | 'edit' | 'live-edit';

export const READ_FIRST_MESSAGE = 'Editing is off during the service';

export interface WorkspaceBarProps {
  state: WorkspaceBarState;
  /** Other editors' initials. */
  presence?: ReactNode;
  layout: WorkspaceLayoutMode;
  /** Without it there is no Timeline / Bulk edit switch. */
  onLayoutChange?: (layout: WorkspaceLayoutMode) => void;
  onEdit: () => void;
  onFinish: () => void;
  /** Edit and Finish editing share one position; focus follows it across the swap. */
  toggleRef?: Ref<HTMLButtonElement>;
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
 * of the dark header while editing; at 900 and up it sits in the header row between the sync chip and
 * Share, in one fixed height in every state. Reading a running service under 900 moves to ReadingRow
 * (14.21 T4), so the header is not taller for it. Only planners get it: the host does not render it for
 * volunteers or view-only people.
 */
export function WorkspaceBar({ state, presence, layout, onLayoutChange, onEdit, onFinish, toggleRef }: WorkspaceBarProps) {
  if (state === 'read') {
    return (
      <div className="v3-wsbar" data-state="read">
        <ReadControls presence={presence} onEdit={onEdit} toggleRef={toggleRef} />
      </div>
    );
  }
  return (
    <div className="v3-wsbar" data-state={state}>
      {onLayoutChange ? (
        <SegmentedSwitch<WorkspaceLayoutMode>
          label="Workspace layout"
          value={layout}
          onChange={onLayoutChange}
          options={[
            { value: 'timeline', label: 'Timeline', icon: <ListBulletIcon aria-hidden="true" className="v3-ic" /> },
            { value: 'bulk', label: 'Bulk edit', icon: <TableCellsIcon aria-hidden="true" className="v3-ic" /> },
          ]}
        />
      ) : null}
      <span className="v3-wsbar-gap" />
      {presence}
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
