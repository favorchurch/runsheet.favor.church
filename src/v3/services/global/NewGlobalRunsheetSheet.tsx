'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Button, Dialog, Note, Select } from '@/v3/ui';
import {
  EMPTY_GLOBAL_START,
  GLOBAL_BEING_CREATED_ERROR,
  GLOBAL_BEING_CREATED_TITLE,
  GLOBAL_FOOTNOTE,
  GLOBAL_ROCK_REFUSED,
  GLOBAL_SOURCE,
  eventOption,
  globalTemplateValue,
  parseGlobalStart,
  sheetManilaLine,
  sheetWhen,
  takenNote,
  type GlobalRowView,
  type ViewerZone,
} from './model';
import type { GlobalActions } from './types';
import type { GlobalTemplateGroup } from '@/lib/v3/global';
import { CAMPUS_NAMES } from '../model';

export interface SheetAlert {
  title: string;
  body: string;
}

/** Someone else created the runsheet first (R7). */
export interface TakenRunsheet {
  channelId: number;
  createdBy: string | null;
}

export interface NewGlobalRunsheetSheetProps {
  open: boolean;
  onClose: () => void;
  /**
   * The event the runsheet is for (from a row's Create runsheet), or null when it was opened from
   * New service: the sheet then adds the Event field over `choices`.
   */
  event: GlobalRowView | null;
  /** Events without a runsheet, for the Event field. */
  choices: GlobalRowView[];
  templates: GlobalTemplateGroup[];
  viewerZone: ViewerZone;
  actions: GlobalActions;
  /** Where to go once the runsheet exists. Defaults to router.push. */
  onOpenRunsheet?: (href: string) => void;
  /** Runs after the sheet closes with a runsheet someone else created, so the list can re-read. */
  onTaken?: () => void;
  /** Fixtures and tests: start in a state. */
  initialBusy?: boolean;
  initialAlert?: SheetAlert | null;
  initialTaken?: TakenRunsheet | null;
  /** Fixtures and tests: start on the "being created by someone else" notice. */
  initialInProgress?: boolean;
  initialStart?: string;
  initialEventKey?: string;
}

/**
 * The New Global runsheet sheet (R5 to R8): the event block is read-only because Rock already fixes
 * the campus, type, date and schedule; the only choice is what to start from.
 */
export function NewGlobalRunsheetSheet(props: NewGlobalRunsheetSheetProps) {
  const { open, onClose, event, choices, templates, viewerZone, actions, onOpenRunsheet, onTaken } = props;
  const router = useRouter();
  const uid = useId();
  const [startFrom, setStartFrom] = useState(props.initialStart ?? EMPTY_GLOBAL_START);
  const [pickedKey, setPickedKey] = useState(props.initialEventKey ?? choices[0]?.key ?? '');
  const [busy, setBusy] = useState(Boolean(props.initialBusy));
  const [alert, setAlert] = useState<SheetAlert | null>(props.initialAlert ?? null);
  const [taken, setTaken] = useState<TakenRunsheet | null>(props.initialTaken ?? null);
  // Another request is still seeding this occurrence: not a Rock refusal, nothing to retry here.
  const [inProgress, setInProgress] = useState(Boolean(props.initialInProgress));
  const settled = Boolean(taken) || inProgress;

  if (!open) return null;

  const target = event ?? choices.find((c) => c.key === pickedKey) ?? choices[0] ?? null;
  const go = (href: string) => (onOpenRunsheet ? onOpenRunsheet(href) : router.push(href));

  const close = () => {
    if (busy) return;
    onClose();
    if (settled) onTaken?.();
  };

  const openTaken = () => {
    if (!taken) return;
    onClose();
    go(`/services/${taken.channelId}`);
  };

  const submit = async () => {
    const start = parseGlobalStart(startFrom);
    if (busy || !target || !start) return;
    setAlert(null);
    setBusy(true);
    let result: Awaited<ReturnType<GlobalActions['createGlobalRunsheet']>> | null = null;
    try {
      result = await actions.createGlobalRunsheet({ scheduleId: target.scheduleId, date: target.manilaDate, startFrom: start });
    } catch {
      result = null;
    }
    if (result?.ok && result.status === 'created') {
      // Stay busy while the rundown opens, so a second press cannot create again.
      go(`/services/${result.channelId}`);
      return;
    }
    setBusy(false);
    if (result?.ok) {
      setTaken({ channelId: result.channelId, createdBy: result.createdBy });
      return;
    }
    if (result && !result.ok && result.error === GLOBAL_BEING_CREATED_ERROR) {
      setInProgress(true);
      return;
    }
    setAlert(!result || result.code === 'rock-error' ? GLOBAL_ROCK_REFUSED : { title: 'Nothing was created.', body: result.error });
  };

  const note = taken ? takenNote(taken.createdBy) : null;

  return (
    <Dialog
      open
      onClose={close}
      title="New Global runsheet"
      closeOnScrim={!busy}
      footer={
        inProgress ? (
          <Button onClick={close}>Close</Button>
        ) : taken ? (
          <>
            <Button onClick={close}>Close</Button>
            <Button variant="primary" onClick={openTaken}>
              Open runsheet
            </Button>
          </>
        ) : (
          <>
            <Button onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" className="v3-gl-creating" busy={busy} busyLabel="Creating in Rock" disabled={!target} onClick={submit}>
              Create runsheet
            </Button>
          </>
        )
      }
    >
      <div className="v3-ns">
        {note ? (
          <div role="status" className="v3-ns-alert">
            <Note>
              <b className="v3-ns-alert-t">{note.title}</b>
              <span>{note.body}</span>
            </Note>
          </div>
        ) : null}
        {inProgress ? (
          <div role="status" className="v3-ns-alert">
            <Note>
              <b className="v3-ns-alert-t">{GLOBAL_BEING_CREATED_TITLE}</b>
              <span>{GLOBAL_BEING_CREATED_ERROR}</span>
            </Note>
          </div>
        ) : null}
        {alert ? (
          <div role="alert" className="v3-ns-alert">
            <Note tone="bad">
              <b className="v3-ns-alert-t">{alert.title}</b>
              <span>{alert.body}</span>
            </Note>
          </div>
        ) : null}

        {!event && !settled ? (
          <Select id={`${uid}-event`} label="Event" value={target?.key ?? ''} disabled={busy} onChange={(e) => setPickedKey(e.target.value)}>
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {eventOption(c)}
              </option>
            ))}
          </Select>
        ) : null}

        {target ? (
          <div className="v3-gl-sum">
            <span className="v3-gl-sum-t">{target.name}</span>
            <span className="v3-gl-sum-m">{sheetWhen(target, viewerZone)}</span>
            {target.away ? <span className="v3-gl-sum-m v3-gl-mnl">{sheetManilaLine(target)}</span> : null}
            <span className="v3-gl-sum-m">{target.categoryName ? `${GLOBAL_SOURCE}, ${target.categoryName}` : GLOBAL_SOURCE}</span>
          </div>
        ) : null}

        {settled ? null : (
          <>
            <Select id={`${uid}-start`} label="Start from" value={startFrom} disabled={busy} onChange={(e) => setStartFrom(e.target.value)}>
              <option value={EMPTY_GLOBAL_START}>Empty runsheet</option>
              {templates.map((group) => (
                <optgroup key={group.campus} label={`${CAMPUS_NAMES[group.campus]} templates`}>
                  {group.templates.map((t) => (
                    <option key={t.id} value={globalTemplateValue(t.id)}>
                      {t.name} template
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
            <p className="v3-small v3-muted">{GLOBAL_FOOTNOTE}</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
