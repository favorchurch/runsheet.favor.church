'use client';

import { ArrowPathIcon, SignalIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useMemo } from 'react';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import type { CachedPlan } from '@/v3/offline/types';
import { formatConfirmed } from '@/v3/offline/time';
import { prepEvent } from '@/v3/prep/model';
import { useShellDestination } from '@/v3/shell/ShellContext';
import { Button, Spinner } from '@/v3/ui';
import { workspaceHeading } from '@/v3/workspace/heading';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import type { SavedCopyMarks } from '@/v3/workspace/savedView';

export interface SavedRunsheetProps {
  copy: CachedPlan;
  /** The Runsheet tab (no Back) or a link to one service. */
  entry: 'tab' | 'link';
  /** The service is running by the campus clock: the copy's line is the warning one. */
  running?: boolean;
  /** The fresh read did not answer with the runsheet, or the connection was lost during it. */
  failed?: boolean;
  retrying?: boolean;
  /** The device has no connection, so nothing is being read. */
  offline?: boolean;
  onRetry?: () => void;
}

/**
 * The copy of a runsheet kept on this device, in the workspace, while the current one is read (issue
 * 624). It is read-only at the source: the plan says it cannot be edited and no save, edit, live,
 * roster, delete, apply or start action is given, so no control has one to send.
 */
export function SavedRunsheet({ copy, entry, running = false, failed = false, retrying = false, offline = false, onRetry }: SavedRunsheetProps) {
  const { plan, globalTime } = copy;
  const readOnly = useMemo(() => ({ ...plan, canEdit: false }), [plan]);
  const schedule = serviceSchedule(plan.name);
  // As on the fresh page: a template is not a service and keeps Services highlighted.
  useShellDestination(schedule.template ? 'services' : undefined);
  const time = formatConfirmed(copy.confirmedAt);
  const couldNot = offline || (failed && !retrying);

  const marks: SavedCopyMarks = {
    chip: (
      <span className="v3-sync v3-rs-chip" role="status">
        {couldNot ? <span className="v3-ic-s v3-rs-nospin" aria-hidden="true" /> : <Spinner />}
        <span className="v3-rs-chip-t">From {time}</span>
      </span>
    ),
    note: (place) => {
      // From 900 the bar's line is about editing: a viewer's is for narrower screens, until the service runs
      // or the read stops.
      const narrow = place === 'bar' && !running && !couldNot && !plan.canEdit;
      const editing = plan.canEdit ? ' You can edit after that.' : '';
      // From 900 the header chip has the time, and the bar's line leaves it out.
      const from = place === 'bar' ? 'v3-rs-from' : undefined;
      return (
        <div className={`v3-rs-note v3-rs-note-${place}`} data-running={running || undefined} data-stopped={couldNot || undefined} data-narrow={narrow || undefined} role="status">
          {running ? <SignalIcon aria-hidden="true" className="v3-ic" /> : couldNot ? <SignalSlashIcon aria-hidden="true" className="v3-ic" /> : <Spinner />}
          <span>
            {running ? (
              `Service is running. This copy is from ${time}. ${!couldNot ? 'Getting the latest.' : offline ? 'You are offline.' : 'Could not get the latest.'}`
            ) : offline ? (
              <>
                You are offline.<span className={from}> It is from {time}.</span>
              </>
            ) : (
              <>
                <span className={from}>From {time}. </span>
                {couldNot ? 'Could not get the latest.' : `Getting the latest.${editing}`}
              </>
            )}
          </span>
          {couldNot || retrying ? (
            <Button icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} busy={retrying && !couldNot} busyLabel="Trying" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      );
    },
    notesSectionShown: Boolean(plan.notesSectionShown),
    notesFailed: couldNot,
    global: Boolean(schedule.global),
  };

  return (
    <ServiceWorkspace
      key={plan.channelId}
      plan={readOnly}
      {...workspaceHeading(plan.name, plan.subtitle, schedule, globalTime, plan.templateName)}
      campus={schedule.campusName}
      globalTime={globalTime}
      songs={copy.songs}
      entry={entry}
      // Read only: the prep line shows, and there is no way to move the start.
      prep={prepEvent(plan.name, schedule)}
      saved={marks}
    />
  );
}
