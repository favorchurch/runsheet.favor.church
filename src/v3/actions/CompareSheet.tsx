'use client';

import { useMemo, useState } from 'react';
import { Button, Dialog, Note, Select, Spinner, VisuallyHidden } from '@/v3/ui';
import { comparePlans, type ActivityDifference, type FieldDifference, type PlanComparison } from './compare';
import { compareTargets, copyTargets, formatServiceTime, serviceLabel } from './services';
import type { ServiceActionsApi, ServiceOption } from './types';
import { useLoad } from './useLoad';
import type { ServicePlan } from '@/lib/v3/plan/types';

function Parts({ field }: { field: FieldDifference }) {
  return (
    <>
      {field.parts.map((part, index) => {
        if (part.kind === 'del') {
          return (
            <del key={index}>
              <VisuallyHidden>Removed: </VisuallyHidden>
              {part.text}
            </del>
          );
        }
        if (part.kind === 'ins') {
          return (
            <ins key={index}>
              <VisuallyHidden>Added: </VisuallyHidden>
              {part.text}
            </ins>
          );
        }
        return <span key={index}>{part.text}</span>;
      })}
    </>
  );
}

function DifferenceRow({ difference, otherName }: { difference: ActivityDifference; otherName: string }) {
  return (
    <li>
      <div className="v3-act-diff-t">{difference.title}</div>
      {difference.kind === 'only-here' ? <div>Only in this service</div> : null}
      {difference.kind === 'only-there' ? <div>Only in {otherName}</div> : null}
      {difference.fields.map((field) => (
        <div key={field.key}>
          {field.label} <Parts field={field} />
        </div>
      ))}
    </li>
  );
}

function summary(comparison: PlanComparison): string {
  const same = comparison.sameCount === 1 ? '1 activity is the same.' : `${comparison.sameCount} activities are the same.`;
  return comparison.differenceCount === 0 ? `No differences. ${same}` : same;
}

/**
 * Compare with another service (D11): pick a service, see its inline differences. Red is the other
 * service and green is this plan, read from the other to this one.
 */
export function CompareSheet({
  plan,
  api,
  now,
  thisTime,
  onClose,
  onCopyChanges,
}: {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'loadPlan'>;
  now: Date;
  /** This service's start time, e.g. "9:00 AM". */
  thisTime?: string;
  onClose: () => void;
  /** Editors get a shortcut to Copy changes. */
  onCopyChanges?: () => void;
}) {
  const listing = useLoad(() => api.listServices({ includeArchived: true }), plan.channelId);
  const [picked, setPicked] = useState<number | null>(null);

  const options: ServiceOption[] = useMemo(
    () => (listing.state.status === 'ready' && listing.state.data.success ? compareTargets({ channelId: plan.channelId, name: plan.name }, listing.state.data.services) : []),
    [listing.state, plan.channelId, plan.name],
  );
  const selected = options.find((option) => option.channelId === picked) ?? options[0];

  const comparison = useLoad(async () => {
    if (!selected) return null;
    const loaded = await api.loadPlan(selected.channelId);
    if (!loaded.success) throw new Error(loaded.error);
    return comparePlans(plan, loaded.plan);
  }, selected?.channelId ?? null);

  // Identical to one destination does not mean there is nothing to copy to its siblings.
  const showCopy = onCopyChanges && listing.state.status === 'ready' && listing.state.data.success
    && copyTargets(plan, listing.state.data.services).some((option) => (
      option.channelId !== selected?.channelId
      || (comparison.state.status === 'ready' && (comparison.state.data?.differenceCount ?? 0) > 0)
    ));

  const otherTime = selected ? formatServiceTime(selected.time) : '';
  const title = otherTime ? `Compare with ${otherTime}` : 'Compare with another service';

  let body;
  if (listing.state.status === 'loading') {
    body = (
      <p className="v3-act-status" role="status">
        <Spinner /> Loading services
      </p>
    );
  } else if (listing.state.status === 'error' || !listing.state.data.success) {
    body = (
      <div role="alert">
        <Note tone="bad">
          <b>Could not list services.</b> Check your connection and try again.
        </Note>
        <div className="v3-act-gap">
          <Button onClick={listing.retry}>Try again</Button>
        </div>
      </div>
    );
  } else if (options.length === 0) {
    body = <p className="v3-muted">There is no other service to compare with.</p>;
  } else {
    const result = comparison.state;
    body = (
      <>
        <Select
          label={`Compare this ${thisTime ? `${thisTime} ` : ''}plan with`}
          value={String(selected.channelId)}
          onChange={(event) => setPicked(Number(event.target.value))}
        >
          {options.map((option) => (
            <option key={option.channelId} value={option.channelId}>
              {serviceLabel(option, now)}
            </option>
          ))}
        </Select>
        {result.status === 'loading' ? (
          <p className="v3-act-status" role="status">
            <Spinner /> Comparing
          </p>
        ) : result.status === 'error' || !result.data ? (
          <div role="alert" className="v3-act-gap">
            <Note tone="bad">
              <b>Could not read that service.</b> Nothing was changed.
            </Note>
            <div className="v3-act-gap">
              <Button onClick={comparison.retry}>Try again</Button>
            </div>
          </div>
        ) : (
          <>
            <p className="v3-act-lead">
              <b>
                {result.data.differenceCount === 1 ? '1 difference.' : `${result.data.differenceCount} differences.`}
              </b>{' '}
              <span className="v3-muted">{summary(result.data)}</span>
            </p>
            {result.data.differences.length > 0 ? (
              <ul className="v3-act-diffs" aria-label="Differences">
                {result.data.differences.map((difference, index) => (
                  <DifferenceRow key={index} difference={difference} otherName={serviceLabel(selected, now)} />
                ))}
              </ul>
            ) : null}
            <p className="v3-act-small v3-muted">
              Red is {otherTime || 'the other service'}. Green is this {thisTime ? `${thisTime} ` : ''}plan.
            </p>
          </>
        )}
      </>
    );
  }

  return (
    <Dialog
      open
      size="wide"
      onClose={onClose}
      title={title}
      footer={
        <div className="v3-act-compare-footer">
          <Button variant="primary" onClick={onClose}>Close</Button>
          {showCopy ? (
            <Button variant="quiet" aria-label="Copy changes to other services" onClick={onCopyChanges}>
              Copy changes
            </Button>
          ) : null}
        </div>
      }
    >
      {body}
    </Dialog>
  );
}
