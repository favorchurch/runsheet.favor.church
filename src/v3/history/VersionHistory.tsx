'use client';

import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { Button, Dialog, Note, Spinner, VisuallyHidden } from '@/v3/ui';
import { formatVersionTime, groupVersions, planRestore, type HistoryVersion } from './model';
import type { AppliedDeletes, HistoryClient } from './types';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; entries: V3ChangeLogEntry[] }
  | { status: 'unavailable' }
  | { status: 'error' };

type Outcome = { tone: 'ok' | 'warn' | 'bad'; text: string };

/** What the version being confirmed would recreate. */
type Preview = { status: 'loading' } | { status: 'ready'; deletes: AppliedDeletes } | { status: 'error' };

const NO_DELETES: AppliedDeletes = { comingBack: [], back: {} };

/** How asking for the deleted activities ended. `error` covers all of them; `failed` names each. */
interface Recreated {
  asked: number;
  restored: number;
  failed: Array<{ title: string; error: string }>;
  error?: string;
}

export interface VersionHistoryProps {
  open: boolean;
  onClose: () => void;
  plan: Pick<ServicePlan, 'channelId' | 'columns' | 'activities' | 'canEdit' | 'loadedAt'>;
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

/** True when an apply may have deleted something after `revision`: only then is the server asked. */
function mayHaveAppliedDeletes(entries: readonly V3ChangeLogEntry[], revision: number): boolean {
  const points = entries.filter((e) => e.fieldKey === APPLY_POINT_FIELD_KEY);
  if (points.length === 0) return false;
  return points.some((e) => e.revision >= revision) || entries.some((e) => e.revision > revision && e.fieldKey === 'activity' && e.afterValue === null);
}

const deletedActivities = (count: number) => `${count} deleted ${count === 1 ? 'activity' : 'activities'}`;

function outcomeOf(total: number, saved: number, conflicts: number, failure: string | null, when: string, recreated: Recreated): Outcome {
  const { asked, restored, failed, error } = recreated;
  const came = restored > 0 ? `${deletedActivities(restored)} came back. ` : '';
  const counted = `${saved} of ${total} ${total === 1 ? 'field was' : 'fields were'} restored.`;
  const changedAgain = `${conflicts} changed again while restoring and were left as they are.`;
  if (failure) {
    const notBack = asked > 0 ? ` ${deletedActivities(asked)} did not come back.` : '';
    return { tone: 'bad', text: `Restore stopped: ${failure} ${counted} Nothing else changed.${notBack}` };
  }
  if (error || failed.length > 0) {
    const fields = total > 0 ? `${counted} ${conflicts > 0 ? `${changedAgain} ` : ''}` : '';
    const missed = error ?? failed.map((f) => `“${f.title}” did not come back: ${f.error}`).join(' ');
    return { tone: 'bad', text: `${fields}${came}${missed}` };
  }
  if (conflicts > 0) {
    return { tone: 'warn', text: `Restored ${saved} of ${total} fields. ${changedAgain}${came ? ` ${came.trim()}` : ''}` };
  }
  return { tone: 'ok', text: `Restored the version from ${when}. ${came}It is saved as a new version on top.` };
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
  const [outcome, setOutcome] = useState<Outcome | null>(null);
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
    } catch {
      apply({ status: 'error' });
    }
  }, [client, channelId]);

  useEffect(() => {
    if (!open) return;
    setOutcome(null);
    setConfirm(null);
    if (!offline) void reload();
  }, [open, offline, reload]);

  const entries = useMemo(() => (load.status === 'ready' ? load.entries : []), [load]);
  const versions = useMemo(() => groupVersions(entries, plan), [entries, plan]);
  const clock = now ?? new Date();
  const when = (version: HistoryVersion) => formatVersionTime(version.at, clock, timeZone);
  const deletes = preview.status === 'ready' ? preview.deletes : null;
  const pending = useMemo(() => (confirm && deletes ? planRestore(entries, confirm.revision, plan, deletes) : null), [confirm, deletes, entries, plan]);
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
    } catch {
      answer({ status: 'error' });
    }
  };

  const recreate = async (revision: number): Promise<Recreated> => {
    const none = { asked: comingBack, restored: 0, failed: [] };
    if (comingBack === 0) return none;
    try {
      const result = await client.restoreAppliedDeletes!(channelId, revision);
      return result.success ? { ...none, ...result } : { ...none, error: `${deletedActivities(comingBack)} did not come back: ${result.error}` };
    } catch {
      return {
        ...none,
        error: `Could not confirm that ${deletedActivities(comingBack)} came back. Restore this version again to check: no second copy is made.`,
      };
    }
  };

  const restore = async (version: HistoryVersion) => {
    if (!pending || restoring) return;
    setRestoring(true);
    let saved = 0;
    let conflicts = 0;
    let failure: string | null = null;
    for (const write of pending.writes) {
      try {
        const result = await client.saveField(prepareSaveFieldInput(plan, write));
        if (result.status === 'saved') saved += 1;
        else if (result.status === 'conflict') conflicts += 1;
        else {
          failure = result.error;
          break;
        }
      } catch {
        failure = 'Rock could not be reached.';
        break;
      }
    }
    // After a failed field write nothing else is tried.
    const recreated = failure ? { asked: comingBack, restored: 0, failed: [] } : await recreate(version.revision);
    setRestoring(false);
    setConfirm(null);
    setOutcome(outcomeOf(pending.writes.length, saved, conflicts, failure, when(version), recreated));
    // An activity that did not come back may still have left a row, so the plan is read again.
    if (saved > 0 || (!failure && recreated.asked > 0)) {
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
        {outcome ? <Note tone={outcome.tone}>{outcome.text}</Note> : null}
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
              pending.blankKept ? null : <p className="v3-muted">The runsheet already matches this version. There is nothing to restore.</p>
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
            {pending && pending.skipped > 0 ? (
              <Note>Added, moved or deleted activities stay as they are now. Bring back a deleted activity with Undo.</Note>
            ) : null}
          </>
        ) : null}
      </Dialog>
    </>
  );
}
