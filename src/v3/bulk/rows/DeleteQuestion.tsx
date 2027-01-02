'use client';

import { TrashIcon } from '@heroicons/react/24/outline';
import { useRef, type RefObject } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { removalMoves } from '@/v3/sections/sheet/model';
import { Button } from '@/v3/ui/Button';
import { Dialog } from '@/v3/ui/Dialog';
import { deleteLabel, deleteTitle, keptUnder, namedRows } from './removal';

export interface DeleteQuestionProps {
  /** The rows not deleted yet, and those of them the answer would delete, both in table order. */
  live: readonly PlanActivity[];
  gone: readonly PlanActivity[];
  /** The runsheet's start on the clock the Table shows. */
  serviceStart: number;
  /** What takes the focus when the question closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  /** A Save is on its way, or the draft is another tab's: nothing can be deleted now. */
  locked: boolean;
  onCancel: () => void;
  onDelete: () => void;
}

/** The question before the Table deletes rows (runsheet 756). It opens on Cancel. */
export function DeleteQuestion({ live, gone, serviceStart, returnFocusRef, locked, onCancel, onDelete }: DeleteQuestionProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const stay = keptUnder(live, gone);
  const moves = removalMoves(
    live,
    gone.map((row) => row.id),
    serviceStart,
  );
  return (
    <Dialog
      open
      onClose={onCancel}
      title={deleteTitle(gone)}
      initialFocusRef={cancel}
      returnFocusRef={returnFocusRef}
      footer={
        <>
          <Button ref={cancel} onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" icon={<TrashIcon aria-hidden="true" className="v3-ic" />} disabled={locked} onClick={onDelete}>
            {deleteLabel(gone)}
          </Button>
        </>
      }
    >
      <p>
        <b>{namedRows(gone)}</b>.{stay ? ' ' + stay : ''}
        {moves ? ' ' + moves : ''}
      </p>
    </Dialog>
  );
}
