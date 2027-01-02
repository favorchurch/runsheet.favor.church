'use client';

import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import { SONG_FIELD_KEY, type SaveFieldInput, type ServicePlan } from '@/lib/v3/plan/types';
import type { PutBackPreview } from '@/lib/v3/reset/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { reportActionError } from '@/v3/recovery/appUpdate';
import type { ResetController } from '@/v3/reset/controller';
import { SinceList } from '@/v3/reset/SinceList';
import { isUntouched, putBackLine } from '@/v3/reset/words';
import { Button, Dialog, Note, Spinner, VisuallyHidden } from '@/v3/ui';
import { changedBefore, fieldLabel, formatVersionTime, groupVersions, planRestore, resetPoints, withoutUndone, type HistoryVersion } from './model';
import { deletedActivities, reportOf, runWrites, type ActivitiesRun, type RestoreReport } from './restore';
import type { AppliedDeletes, HistoryClient } from './types';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; entries: V3ChangeLogEntry[] }
  | { status: 'unavailable' }
  | { status: 'error' };

/** What the version being confirmed would recreate. */
type Preview =
  | { status: 'loading' }
  /** `undone`: the reset after the version, which the runsheet was put back from already. */
  | { status: 'ready'; deletes: AppliedDeletes; undone?: number }
  /** A reset came after the version: the whole runsheet saved with it comes back. */
  | { status: 'whole'; point: number; preview: PutBackPreview; again?: boolean }
  | { status: 'error' };

const NO_DELETES: AppliedDeletes = { comingBack: [], back: {} };

export interface VersionHistoryProps {
  open: boolean;
  onClose: () => void;
  plan: Pick<ServicePlan, 'channelId' | 'columns' | 'activities' | 'canEdit' | 'loadedAt'> & Partial<Pick<ServicePlan, 'serviceStartMinutes'>>;
  client: HistoryClient;
  /** History needs a connection: offline it says so instead of loading. */
  offline?: boolean;
  /** A restore saved at least one field: reload the plan. */
  onRestored?: () => void;
  /** T21: a planner reading a running service sees the versions without Restore (SPEC 13.4, R4). */
  readFirst?: boolean;
  /** Issue 309: brings the whole runsheet back from before a reset. Without it a reset is not undone from here. */
  putBack?: ResetController['history'];
  /** Fixtures and tests: a fixed clock and time zone for the version times. */
  now?: Date;
  timeZone?: string;
}

const ROW_COLUMNS = { gridTemplateColumns: 'minmax(0, 1fr) auto' } as const;
/** The versions sit in one card (D10, M40); the last row's rule is the card's edge. */
/** The list as one card: the v3-panel surface, rule and radius tokens, rows edge to edge. */
const CARD = { padding: 0, overflow: 'hidden' } as const;
/** Long activity titles wrap inside the result instead of widening the sheet. */
const RESULT = { overflowWrap: 'anywhere' } as const;
const RESULT_LIST = { marginTop: 'var(--s2)' } as const;
/** Room around the result, and between entries, which can each wrap over several lines (issue 501). */
const RESULT_ROOM = { margin: 'var(--s3) 0' } as const;
const RESULT_ENTRY = { marginTop: 'var(--s2)' } as const;

/** What the client answers, or a failure it did not say. */
const answered = <T,>(work: Promise<T>): Promise<T | null> => work.catch(() => null);

/** True when an apply may have deleted something after `revision`: only then is the server asked. */
function mayHaveAppliedDeletes(entries: readonly V3ChangeLogEntry[], revision: number): boolean {
  const points = entries.filter((e) => e.fieldKey === APPLY_POINT_FIELD_KEY);
  if (points.length === 0) return false;
  return points.some((e) => e.revision >= revision) || entries.some((e) => e.revision > revision && e.fieldKey === 'activity' && e.afterValue === null);
}

function RestoreResult({ report }: { report: RestoreReport }) {
  return (
    <Note tone={report.tone}>
      <div style={RESULT}>
        <p>{report.text}</p>
        {report.lists.map((list) => (
          <div key={list.title} style={RESULT_LIST}>
            <p>
              <b>{list.title}</b>
            </p>
            <ul aria-label={list.title}>
              {list.items.map((item, index) => (
                <li key={index} style={RESULT_ENTRY}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Note>
  );
}

/**
 * Version history (SPEC "Collaboration", D10 and M40): every saved change with time, person and
 * summary, newest first. Restore asks first, then writes the older values back through saveField
 * and recreates what an apply deleted, so the restore itself is a new version on top and nothing is
 * erased. Viewers see the list only.
 */
export function VersionHistory({ open, onClose, plan, client, offline = false, onRestored, readFirst = false, putBack, now, timeZone }: VersionHistoryProps) {
  const canRestore = plan.canEdit && !readFirst;
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [confirm, setConfirm] = useState<HistoryVersion | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });
  const channelId = plan.channelId;

  // A full history read can take several pages: only the latest reload may set the list.
  const loadSeq = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    const apply = (next: Load) => {
      if (seq === loadSeq.current) setLoad(next);
    };
    setLoad({ status: 'loading' });
    try {
      const result = await client.listChanges(channelId);
      if (result.success && !result.available) apply({ status: 'unavailable' });
      else if (!result.success) apply({ status: 'error' });
      else apply({ status: 'ready', entries: result.entries ?? [] });
    } catch (error) {
      reportActionError(error);
      apply({ status: 'error' });
    }
  }, [client, channelId]);

  useEffect(() => {
    if (!open) return;
    setReport(null);
    setConfirm(null);
    if (!offline) void reload();
  }, [open, offline, reload]);

  const entries = useMemo(() => (load.status === 'ready' ? load.entries : []), [load]);
  const versions = useMemo(() => groupVersions(entries, plan), [entries, plan]);
  const clock = now ?? new Date();
  const when = (version: HistoryVersion) => formatVersionTime(version.at, clock, timeZone);
  const deletes = preview.status === 'ready' ? preview.deletes : null;
  const undone = preview.status === 'ready' ? preview.undone : undefined;
  const whole = preview.status === 'whole' ? preview : null;
  // The classic editor's changes are not logged, so a conflict is how the sheet learns that music was
  // switched off since a logged "0". It is left that time; the next restore sends the right base.
  const notMusic = useRef(new Set<number>());
  const pending = useMemo(
    () => (confirm && deletes ? planRestore(undone === undefined ? entries : withoutUndone(entries, undone), confirm.revision, plan, deletes, notMusic.current) : null),
    [confirm, deletes, undone, entries, plan],
  );
  const comingBack = deletes?.comingBack.length ?? 0;

  /** The first reset or put back after a version: the runsheet saved with it is the nearest to that version. */
  const resetPointAfter = (version: HistoryVersion) => (putBack ? resetPoints(entries).find((revision) => revision > version.revision) : undefined);
  const resetAfter = confirm !== null && resetPointAfter(confirm) !== undefined;

  // Only the answer for the version now being confirmed counts.
  const previewSeq = useRef(0);
  const askToRestore = async (version: HistoryVersion) => {
    const seq = ++previewSeq.current;
    const answer = (next: Preview) => {
      if (seq === previewSeq.current) setPreview(next);
    };
    setConfirm(version);
    const point = resetPointAfter(version);
    let undone: number | undefined;
    if (point !== undefined) {
      answer({ status: 'loading' });
      const found = await answered(putBack!.preview(point));
      if (found?.status !== 'ready') return answer({ status: 'error' });
      // With fewer activities there than were saved, some have still to come back (after a reset to an empty template).
      if (found.go > 0 || found.back > plan.activities.length || !isUntouched(found)) return answer({ status: 'whole', point, preview: found });
      undone = point;
    }
    if (!client.previewAppliedDeletes || (undone === undefined && !mayHaveAppliedDeletes(entries, version.revision))) {
      answer({ status: 'ready', deletes: NO_DELETES, undone });
      return;
    }
    answer({ status: 'loading' });
    const result = await answered(client.previewAppliedDeletes(channelId, version.revision));
    answer(result?.success ? { status: 'ready', deletes: result, undone } : { status: 'error' });
  };

  /** The title each activity had when the apply deleted it, for one the server says nothing about. */
  const deletedTitle = (id: number) =>
    entries.find((e) => e.itemId === id && e.fieldKey === 'activity' && e.afterValue === null)?.beforeValue || 'Untitled activity';

  const fieldOnActivity = ({ itemId, field }: SaveFieldInput) =>
    `${fieldLabel(field, plan)} on “${plan.activities.find((a) => a.id === itemId)?.titleText || 'Untitled activity'}”`;

  const recreate = async (revision: number, titles: string[]): Promise<ActivitiesRun> => {
    if (titles.length === 0) return { status: 'answered', came: [], failed: [] };
    try {
      const result = await client.restoreAppliedDeletes!(channelId, revision);
      return result.success
        ? { status: 'answered', came: result.came, failed: result.failed }
        : { status: 'answered', came: [], failed: titles.map((title) => ({ title, error: result.error })) };
    } catch (error) {
      reportActionError(error);
      return { status: 'unanswered', titles };
    }
  };

  const saveWrite = async (write: SaveFieldInput) => {
    const result = await client.saveField(prepareSaveFieldInput(plan, write));
    if (write.field === SONG_FIELD_KEY) {
      if (result.status === 'conflict' && result.theirs === '') notMusic.current.add(write.itemId);
      else notMusic.current.delete(write.itemId);
    }
    return result;
  };

  /** Only the state right before the reset is saved whole: what an older version had besides takes a second restore. */
  const older = Boolean(whole && confirm && changedBefore(entries, confirm.revision, whole.point));
  const restoreWhole = async (version: HistoryVersion, { point, preview: shown }: { point: number; preview: PutBackPreview }) => {
    if (restoring) return;
    setRestoring(true);
    setReport(null);
    const end = await putBack!.restore(point, shown);
    setRestoring(false);
    if (end.how === 'changed') return setPreview({ status: 'whole', point, preview: end.preview, again: true });
    setConfirm(null);
    if (end.how === 'unchanged') {
      return setReport({ tone: 'bad', text: `Could not restore. ${end.error ? `${end.error} ` : ''}Nothing was changed. Try again.`, lists: [] });
    }
    void reload();
    // The reset's own sheet says what stands and how to go on.
    if (end.how === 'stopped') return;
    const differs = end.how === 'differs' ? [{ title: 'Not as they were saved', items: end.activities }] : [];
    const text = older
      ? `The runsheet is back as it was right before the reset. Restore the version from ${when(version)} again to take back what was changed before that.`
      : differs.length > 0
        ? `Restored the version from ${when(version)}, but not every activity is as it was.`
        : `Restored the version from ${when(version)}. It is saved as a new version on top.`;
    setReport({ tone: older || differs.length > 0 ? 'warn' : 'ok', text, lists: differs });
  };

  const restore = async (version: HistoryVersion) => {
    if (whole) return restoreWhole(version, whole);
    if (!pending || restoring) return;
    setRestoring(true);
    setReport(null);
    const run = await runWrites(pending.writes, saveWrite);
    const titles = (deletes?.comingBack ?? []).map(deletedTitle);
    // A restore that stopped early does not try the activities either.
    const activities: ActivitiesRun = run.stop ? { status: 'untried', titles } : await recreate(version.revision, titles);
    setRestoring(false);
    setConfirm(null);
    setReport(reportOf(run, activities, pending.writes.length, when(version), fieldOnActivity));
    // Read the plan again after anything saved, or that may have been: a save with no answer, a Rock
    // error partway through a write, or an activity that did not come back but left a row.
    const mayHaveSaved = run.unanswered !== null || run.refused.some((r) => r.reason === 'rock-error');
    if (run.saved > 0 || mayHaveSaved || (activities.status !== 'untried' && titles.length > 0)) {
      onRestored?.();
      void reload();
    }
  };

  let body;
  if (offline) {
    body = <Note tone="warn">Version history needs a connection. It opens when you are back online.</Note>;
  } else if (load.status === 'loading') {
    body = (
      <p className="v3-muted" role="status">
        <Spinner /> Loading versions
      </p>
    );
  } else if (load.status === 'unavailable') {
    body = <Note>Version history is not available for this runsheet yet. Saves still go to Rock.</Note>;
  } else if (load.status === 'error') {
    body = (
      <Note tone="bad">
        Version history could not be loaded.{' '}
        <Button variant="quiet" onClick={() => void reload()}>
          Try again
        </Button>
      </Note>
    );
  } else if (versions.length === 0) {
    body = <p className="v3-muted">No saved changes yet.</p>;
  } else {
    body = (
      <ul className="v3-rows v3-panel" aria-label="Versions" style={CARD}>
        {versions.map((version, index) => (
          <li key={version.revision} style={index === versions.length - 1 ? { borderBottom: 0 } : undefined}>
            <div className="v3-row" style={ROW_COLUMNS}>
              <span>
                <span className="v3-row-m">
                  {when(version)} · {version.by}
                </span>
                <span className="v3-row-t">{version.summary}</span>
              </span>
              {index === 0 ? (
                <span className="v3-row-m">Current</span>
              ) : canRestore ? (
                <Button onClick={() => void askToRestore(version)} disabled={restoring}>
                  Restore<VisuallyHidden> the version from {when(version)}</VisuallyHidden>
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <Dialog open={open} onClose={onClose} title="Version history" size="wide" canClose={!restoring}>
        <p className="v3-muted">
          Every saved change is a version. Restoring adds a new version on top. Nothing is erased.
          {plan.canEdit && readFirst ? ' Turn on Edit to restore a version.' : ''}
        </p>
        {/* There before the result is, so a screen reader hears the result when it arrives. */}
        <div role="status" aria-label="Restore result">
          {report ? (
            <div style={RESULT_ROOM}>
              <RestoreResult report={report} />
            </div>
          ) : null}
        </div>
        {body}
      </Dialog>
      <Dialog
        open={open && canRestore && confirm !== null}
        onClose={() => !restoring && setConfirm(null)}
        title="Restore this version?"
        closeOnScrim={!restoring}
        canClose={!restoring}
        footer={
          <>
            <Button onClick={() => setConfirm(null)} disabled={restoring}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={<ArrowUturnLeftIcon aria-hidden="true" className="v3-ic" />}
              busy={restoring}
              busyLabel="Restoring"
              disabled={!whole && (!pending || (pending.writes.length === 0 && comingBack === 0))}
              onClick={() => confirm && void restore(confirm)}
            >
              Restore version
            </Button>
          </>
        }
      >
        {confirm ? (
          <>
            <p>
              <b>
                {when(confirm)} · {confirm.by}
              </b>
              : {confirm.summary}
            </p>
            {preview.status === 'loading' ? (
              <p className="v3-muted" role="status">
                <Spinner /> {resetAfter ? 'Checking what comes back' : 'Checking for deleted activities'}
              </p>
            ) : null}
            {preview.status === 'error' ? (
              <Note tone="bad">
                {resetAfter ? 'Could not check what comes back.' : 'Could not check for deleted activities.'}{' '}
                <Button variant="quiet" onClick={() => void askToRestore(confirm)}>
                  Try again
                </Button>
              </Note>
            ) : null}
            {whole ? (
              <>
                {whole.again ? <Note tone="warn">The runsheet changed again. Check and restore again.</Note> : null}
                <SinceList preview={whole.preview} />
                <p className="v3-muted">
                  {putBackLine(whole.preview)}
                  {older ? ' That is how it was right before the reset. Restore this version again after that to take back what was changed earlier.' : ''} This is saved as a new version on top, so you
                  can undo it from here.
                </p>
              </>
            ) : null}
            {!pending ? null : pending.writes.length === 0 && comingBack === 0 ? (
              pending.blankKept || pending.prepKept ? null : <p className="v3-muted">The runsheet already matches this version. There is nothing to restore.</p>
            ) : (
              <p className="v3-muted">
                {pending.writes.length > 0
                  ? `${pending.writes.length} ${pending.writes.length === 1 ? 'field goes' : 'fields go'} back to how they were. `
                  : ''}
                {comingBack > 0 ? `${deletedActivities(comingBack)} ${comingBack === 1 ? 'comes' : 'come'} back. ` : ''}
                {/* Restoring an earlier version does not take a recreated activity out again. */}
                This is saved as a new version on top{comingBack > 0 ? '.' : ', so you can undo it from here.'}
              </p>
            )}
            {pending?.blankKept ? (
              <Note>
                {pending.blankKept === 1
                  ? '1 field that was blank keeps what it holds now.'
                  : `${pending.blankKept} fields that were blank keep what they hold now.`}
              </Note>
            ) : null}
            {pending?.prepKept ? <Note>The prep start stays as it is now.</Note> : null}
            {pending && pending.skipped > 0 ? (
              <Note>Added, moved or deleted activities stay as they are now. Bring back a deleted activity with Undo.</Note>
            ) : null}
          </>
        ) : null}
      </Dialog>
    </>
  );
}
