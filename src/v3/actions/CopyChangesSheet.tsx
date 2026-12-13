'use client';

import { useMemo, useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { Button, Dialog, Note, Spinner } from '@/v3/ui';
import { CheckRow } from './CheckRow';
import { buildCopyCandidates, copyChanges, copyHadProblems, copySummary, type CopyOutcome } from './copyChanges';
import { copyTargets, serviceLabel } from './services';
import type { ServiceActionsApi } from './types';
import { useLoad } from './useLoad';

function toggled<T>(set: ReadonlySet<T>, key: T, on: boolean): Set<T> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

function Results({ outcomes, now }: { outcomes: CopyOutcome[]; now: Date }) {
  return (
    <div className="v3-act-results" role="status">
      {outcomes.map((outcome) => {
        const name = serviceLabel(outcome.target, now);
        if (outcome.error) {
          return (
            <Note key={outcome.target.channelId} tone="bad">
              <b>{name}.</b> {outcome.error} Nothing was copied.
            </Note>
          );
        }
        const clean = outcome.failed.length === 0 && outcome.skipped.length === 0 && outcome.replaced.length === 0;
        return (
          <Note key={outcome.target.channelId} tone={clean ? 'ok' : 'warn'}>
            <b>{name}.</b> {outcome.copied === 1 ? '1 change copied.' : `${outcome.copied} changes copied.`}
            {outcome.alreadyThere > 0 ? ` ${outcome.alreadyThere} already matched.` : ''}
            {outcome.replaced.length > 0 ? ` Replaced this service's own version: ${outcome.replaced.join('; ')}.` : ''}
            {outcome.skipped.length > 0 ? ` Not copied, no matching activity: ${outcome.skipped.join('; ')}.` : ''}
            {outcome.failed.map((failure) => ` ${failure.summary}: ${failure.error}`).join('')}
          </Note>
        );
      })}
    </div>
  );
}

/**
 * Copy changes to other services (M41): pick which recent changes to copy and which services get
 * them. Each target keeps everything that is not ticked. Copies are real saves in the target, so
 * they go live at once and show in its version history.
 */
export function CopyChangesSheet({
  plan,
  api,
  now,
  thisTime,
  onClose,
  onDone,
}: {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'getChangeLog' | 'loadPlan' | 'saveField'>;
  now: Date;
  /** This service's start time, e.g. "9:00 AM". */
  thisTime?: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const loaded = useLoad(async () => {
    const [services, log] = await Promise.all([api.listServices(), api.getChangeLog(plan.channelId)]);
    if (!services.success) throw new Error(services.error);
    return {
      targets: copyTargets({ channelId: plan.channelId, name: plan.name }, services.services),
      candidates: log.success ? buildCopyCandidates(plan, log.entries ?? []) : [],
      historyAvailable: log.success && log.available,
    };
  }, plan.channelId);

  const [changePick, setChangePick] = useState<Set<string> | null>(null);
  const [targetPick, setTargetPick] = useState<Set<number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<CopyOutcome[] | null>(null);

  const data = loaded.state.status === 'ready' ? loaded.state.data : null;
  const changes = useMemo(() => changePick ?? new Set(data?.candidates.filter((c) => c.defaultSelected).map((c) => c.id) ?? []), [changePick, data]);
  const targets = useMemo(() => targetPick ?? new Set(data?.targets.map((t) => t.channelId) ?? []), [targetPick, data]);

  const chosenChanges = data?.candidates.filter((c) => changes.has(c.id)) ?? [];
  const chosenTargets = data?.targets.filter((t) => targets.has(t.channelId)) ?? [];
  const ready = chosenChanges.length > 0 && chosenTargets.length > 0;

  const run = async () => {
    if (busy || !ready) return;
    setBusy(true);
    try {
      const result = await copyChanges(api, { candidates: chosenChanges, targets: chosenTargets });
      if (copyHadProblems(result)) setOutcomes(result);
      else onDone(copySummary(result));
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (outcomes) {
    body = <Results outcomes={outcomes} now={now} />;
  } else if (loaded.state.status === 'loading') {
    body = (
      <p className="v3-act-status" role="status">
        <Spinner /> Loading recent changes
      </p>
    );
  } else if (!data) {
    body = (
      <div role="alert">
        <Note tone="bad">
          <b>Could not load services.</b> Check your connection and try again.
        </Note>
        <div className="v3-act-gap">
          <Button onClick={loaded.retry}>Try again</Button>
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <p className="v3-muted">
          Pick what to copy from this {thisTime ? `${thisTime} ` : ''}plan. Each target keeps everything you do not tick.
        </p>
        <fieldset className="v3-act-set">
          <legend>Changes</legend>
          {data.candidates.length === 0 ? (
            <p className="v3-muted">
              {data.historyAvailable
                ? 'There are no recent changes to copy. Edits made to this service show up here.'
                : 'Change history is not available right now, so there is nothing to copy.'}
            </p>
          ) : (
            data.candidates.map((candidate) => (
              <CheckRow key={candidate.id} checked={changes.has(candidate.id)} onChange={(on) => setChangePick(toggled(changes, candidate.id, on))}>
                {candidate.summary}
              </CheckRow>
            ))
          )}
        </fieldset>
        <fieldset className="v3-act-set">
          <legend>Copy to</legend>
          {data.targets.length === 0 ? (
            <p className="v3-muted">There is no other service on this date at this campus.</p>
          ) : (
            data.targets.map((target) => (
              <CheckRow key={target.channelId} checked={targets.has(target.channelId)} onChange={(on) => setTargetPick(toggled(targets, target.channelId, on))}>
                {serviceLabel(target, now)}
              </CheckRow>
            ))
          )}
        </fieldset>
        <p className="v3-act-small v3-muted">Copied changes go live in those services straight away and appear in their version history.</p>
      </>
    );
  }

  return (
    <Dialog
      open
      size="wide"
      onClose={onClose}
      title="Copy changes to other services"
      footer={
        outcomes ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy}
              busyLabel="Copying"
              disabled={!ready}
              disabledReason={data && !ready ? 'Tick a change and a service.' : undefined}
              onClick={() => void run()}
            >
              {chosenChanges.length === 0 ? 'Copy changes' : `Copy ${chosenChanges.length} ${chosenChanges.length === 1 ? 'change' : 'changes'}`}
            </Button>
          </>
        )
      }
    >
      {body}
    </Dialog>
  );
}
