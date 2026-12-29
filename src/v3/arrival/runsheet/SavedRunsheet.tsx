'use client';

import { ArrowPathIcon, SignalIcon } from '@heroicons/react/24/outline';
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
  /** The fresh read did not answer with the runsheet. */
  failed?: boolean;
  retrying?: boolean;
  /** Try again was pressed with no connection. */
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
  const couldNot = failed && !retrying;

  const marks: SavedCopyMarks = {
    chip: (
      <span className="v3-sync v3-rs-chip" role="status">
        {couldNot ? <span className="v3-ic-s v3-rs-nospin" aria-hidden="true" /> : <Spinner />}
        <span className="v3-rs-chip-t">From {time}</span>
      </span>
    ),
    note: (place) => {
      // From 900 the bar's line is about editing, so a viewer has none there until the service runs.
      if (place === 'bar' && !running && !plan.canEdit) return null;
      const editing = plan.canEdit ? ' You can edit after that.' : '';
      return (
        <div className={`v3-rs-note v3-rs-note-${place}`} data-running={running || undefined} data-editor={plan.canEdit || undefined} role="status">
          {running ? <SignalIcon aria-hidden="true" className="v3-ic" /> : <Spinner />}
          <span>
            {running ? (
              `Service is running. This copy is from ${time}. ${!couldNot ? 'Getting the latest.' : offline ? 'You are offline.' : 'Could not get the latest.'}`
            ) : (
              <>
                {/* From 900 the header chip has the time, and the bar's line leaves it out. */}
                <span className={place === 'bar' ? 'v3-rs-from' : undefined}>From {time}. </span>
                Getting the latest.{editing}
              </>
            )}
          </span>
          {running && failed ? (
            <Button icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} busy={retrying} busyLabel="Trying" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      );
    },
    editor: plan.canEdit,
    notesSectionShown: Boolean(plan.notesSectionShown),
    notesFailed: couldNot,
    global: Boolean(schedule.global),
  };

  return (
    <ServiceWorkspace
      key={plan.channelId}
      plan={readOnly}
      {...workspaceHeading(plan.name, plan.subtitle, schedule, globalTime)}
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
