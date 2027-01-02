'use client';

import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { Button, Dot, Note } from '@/v3/ui';
import { NO_ANSWER, OUTDATED_SAVE, OUTDATED_UNSURE_SAVE } from './words';

/** What the activity editor shows for a draft (issue 542, D2 and D4). */

/** Beside the label of a changed field. A new activity has none. */
export function FieldChanged() {
  return (
    <span className="v3-fstate v3-fstate-local">
      <Dot />
      Changed
    </span>
  );
}

/** "Title", "Title and duration": the first label as written, the rest lower-cased ("LED" stays). */
function fieldList(labels: readonly string[]): string {
  const lower = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(labels.map((label, i) => (i === 0 ? label : lower(label))));
}

/** The note above the foot after a Save that did not fully work. With `partly` it names the fields. */
export function SaveFailedNote({ partly, unanswered, outdated }: { partly?: { notSaved: readonly string[]; saved: readonly string[] }; unanswered?: boolean; outdated?: boolean }) {
  const split = partly && partly.notSaved.length > 0 && partly.saved.length > 0 ? partly : null;
  const savedList = split ? fieldList(split.saved) : '';
  return (
    <div role="alert">
      <Note tone="bad">
        {split ? (
          <>
            <b>
              {fieldList(split.notSaved)} {split.notSaved.length === 1 ? 'is' : 'are'} not saved.
            </b>{' '}
            The {/^[A-Z][a-z]/.test(savedList) ? savedList[0].toLowerCase() + savedList.slice(1) : savedList}{' '}
            {split.saved.length === 1 ? 'is' : 'are'} saved.
          </>
        ) : outdated ? (
          <>
            <b>{(unanswered ? OUTDATED_UNSURE_SAVE : OUTDATED_SAVE).lead}</b>
            {OUTDATED_SAVE.rest}.
          </>
        ) : unanswered ? (
          <>
            <b>{NO_ANSWER.lead}</b>
            {NO_ANSWER.rest}. Press Try again to check.
          </>
        ) : (
          <>
            <b>Could not save.</b> Your changes are still here.
          </>
        )}
      </Note>
    </div>
  );
}

/** Someone else saved a field this editor has changed: both values, and a pick. */
export function DraftConflictNote({
  fieldLabel,
  name,
  theirs,
  mine,
  onKeepMine,
  onUseTheirs,
}: {
  fieldLabel: string;
  name: string;
  /** Both values as shown, e.g. "6 min". */
  theirs: string;
  mine: string;
  onKeepMine: () => void;
  onUseTheirs: () => void;
}) {
  const first = name.trim().split(/\s+/)[0];
  return (
    <div className="v3-note v3-note-warn v3-conflict" role="alert">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        <p className="v3-conflict-t">
          {name.trim() || 'Someone else'} saved {fieldLabel} while you were editing. Yours is not saved.
        </p>
        <p className="v3-small v3-conflict-v">
          <span className="v3-muted">{first ? `${first}’s:` : 'Theirs:'}</span> {theirs} <span className="v3-muted">· Yours:</span> {mine}
        </p>
        <div className="v3-btns">
          <Button onClick={onKeepMine}>Keep mine</Button>
          <Button onClick={onUseTheirs}>{first ? `Use ${first}’s` : 'Use theirs'}</Button>
        </div>
      </div>
    </div>
  );
}

export type FootPhase = 'idle' | 'saving' | 'failed';

/**
 * Cancel and Save, in place of Done. It uses the sheet foot, so the two are equal under 600 and sit right
 * from 600. A failure note sits directly above it.
 */
export function EditorFoot({
  dirty,
  phase = 'idle',
  note,
  saveLabel,
  onCancel,
  onSave,
}: {
  /** Save is off until something changed. */
  dirty: boolean;
  phase?: FootPhase;
  note?: ReactNode;
  /** In place of "Save": "Review" when a change needs a pick first. */
  saveLabel?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <>
      {note ? <div className="v3-de-note">{note}</div> : null}
      <div className="v3-sheet-f v3-ed-f">
        <Button disabled={phase === 'saving'} onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" busy={phase === 'saving'} busyLabel="Saving" disabled={!dirty} onClick={onSave}>
          {saveLabel ?? (phase === 'failed' ? 'Try again' : 'Save')}
        </Button>
      </div>
    </>
  );
}
