'use client';

import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import { SONG_FIELD_KEY, type SaveFieldInput, type ServicePlan } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { reportActionError } from '@/v3/recovery/appUpdate';
import { Button, Dialog, Note, Spinner, VisuallyHidden } from '@/v3/ui';
import { fieldLabel, formatVersionTime, groupVersions, planRestore, type HistoryVersion } from './model';
import { deletedActivities, reportOf, runWrites, type ActivitiesRun, type RestoreReport } from './restore';
import type { AppliedDeletes, HistoryClient } from './types';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; entries: V3ChangeLogEntry[] }
  | { status: 'unavailable' }
  | { status: 'error' };

/** What the version being confirmed would recreate. */
type Preview = { status: 'loading' } | { status: 'ready'; deletes: AppliedDeletes } | { status: 'error' };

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
export function VersionHistory({ open, onClose, plan, client, offline = false, onRestored, readFirst = false, now, timeZone }: VersionHistoryProps) {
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
  // The classic editor's changes are not logged, so a conflict is how the sheet learns that music was
  // switched off since a logged "0". It is left that time; the next restore sends the right base.
  const notMusic = useRef(new Set<number>());
  const pending = useMemo(
    () => (confirm && deletes ? planRestore(entries, confirm.revision, plan, deletes, notMusic.current) : null),
    [confirm, deletes, entries, plan],
  );
  const comingBack = deletes?.comingBack.length ?? 0;

  // Only the answer for the version now being confirmed counts.
  const previewSeq = useRef(0);
  const askToRestore = async (version: HistoryVersion) => {
    const seq = ++previewSeq.current;
    const answer = (next: Preview) => {
      if (seq === previewSeq.current) setPreview(next);
    };
    setConfirm(version);
    if (!client.previewAppliedDeletes || !mayHaveAppliedDeletes(entries, version.revision)) {
      answer({ status: 'ready', deletes: NO_DELETES });
      return;
    }
    answer({ status: 'loading' });
    try {
      const result = await client.previewAppliedDeletes(channelId, version.revision);
      answer(result.success ? { status: 'ready', deletes: result } : { status: 'error' });
    } catch (error) {
      reportActionError(error);
      answer({ status: 'error' });
    }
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

  const restore = async (version: HistoryVersion) => {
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
      <Dialog open={open} onClose={onClose} title="Version history" size="wide">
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
              disabled={!pending || (pending.writes.length === 0 && comingBack === 0)}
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
                <Spinner /> Checking for deleted activities
              </p>
            ) : null}
            {preview.status === 'error' ? (
              <Note tone="bad">
                Could not check for deleted activities.{' '}
                <Button variant="quiet" onClick={() => void askToRestore(confirm)}>
                  Try again
                </Button>
              </Note>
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
