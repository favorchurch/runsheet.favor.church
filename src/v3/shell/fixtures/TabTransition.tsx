'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fixtureActions, fixturePlan, FIXTURE_SONGS } from '@/v3/workspace/fixtures/data';
import { FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond, plannerAssignments } from '@/v3/roster/fixtureData';
import { RosterScreen } from '@/v3/roster/RosterScreen';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { holdAnimationsAt } from '@/v3/ui/fixtures/hold';
import { AppShell } from '../AppShell';
import type { DestinationId } from '../destinations';
import { PageHeader } from '../PageHeader';
import '../shell.css';
import '@/v3/roster/roster.css';
import '@/v3/workspace/workspace.css';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/** How long a fixture waits for its animations to start before it stops looking. */
const GIVE_UP_MS = 4000;

/**
 * A still frame of navigation (SPEC 14.3 C2, C3): the shell shows `from`, then the page changes to
 * `to` and the real fade through and mark slide play, and the page holds them at `atMs`. The bars
 * are never held: they do not move, so they show as they would at that moment.
 */
function HeldNavigation({
  fromPage,
  toPage,
  fromCurrent,
  toCurrent,
  atMs,
}: {
  fromPage: ReactNode;
  toPage: ReactNode;
  fromCurrent: DestinationId;
  toCurrent: DestinationId;
  atMs: number;
}) {
  const [arrived, setArrived] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Two frames, so the first page and the first mark position are painted before the change.
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setArrived(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  useEffect(() => {
    if (!arrived) return;
    const started = performance.now();
    let frame = 0;
    const look = () => {
      // Both the marks and the new body are pinned at the reference instant, or the still is not ready.
      const marks = Array.from(document.querySelectorAll('.v3-mark'));
      const body = Array.from(document.querySelectorAll('.v3-main [data-fade]'));
      if (holdAnimationsAt(marks, atMs) > 0 && holdAnimationsAt(body, atMs) > 0) {
        root.current?.setAttribute('data-held', 'true');
        return;
      }
      if (performance.now() - started < GIVE_UP_MS) frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [arrived, atMs]);

  return (
    <div ref={root} className="contents">
      <AppShell user={MARA} rosterCount={1} current={arrived ? toCurrent : fromCurrent}>
        {arrived ? toPage : fromPage}
      </AppShell>
    </div>
  );
}

/** Where each still is held: the new body has just begun to come in, 8 ms after its 70 ms delay. */
export const TAB_TRANSITION_MS = 78;
export const OPEN_SERVICE_MS = 90;

function HomePlaceholder() {
  return (
    <>
      <PageHeader title="Home" sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <p className="v3-muted">Home body, leaving.</p>
      </div>
    </>
  );
}

/** MG-35: Home to Roster on a tab tap. The bars stay, the mark is on its way, the new body is fading in. */
export function TabTransitionMid() {
  return (
    <HeldNavigation
      fromCurrent="home"
      toCurrent="roster"
      atMs={TAB_TRANSITION_MS}
      fromPage={<HomePlaceholder />}
      toPage={
        <RosterScreen
          today={FIXTURE_TODAY}
          data={{ state: 'ready', assignments: plannerAssignments() }}
          respond={fixtureRespond}
          loadedAt={FIXTURE_LOADED_AT}
          online
          initial={{ tip: false }}
        />
      }
    />
  );
}

function OpenedWorkspace() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  return (
    <ServiceWorkspace
      plan={plan}
      title="Sunday Service"
      time="9:00 AM"
      sub="Sun 20 Dec · Manila · Main Auditorium"
      campus="Manila"
      savedAt="9:46 AM"
      songs={FIXTURE_SONGS}
      actions={actions}
      moreItems={[]}
    />
  );
}

/** MG-36: a service opened from the Services list. The workspace bar replaces the page bar at once, the body fades in. */
export function OpenServiceMid() {
  return (
    <HeldNavigation
      fromCurrent="services"
      toCurrent="runsheet"
      atMs={OPEN_SERVICE_MS}
      fromPage={
        <>
          <PageHeader title="Services" sub="Manila campus" />
          <div className="v3-page">
            <p className="v3-muted">Services body, leaving.</p>
          </div>
        </>
      }
      toPage={<OpenedWorkspace />}
    />
  );
}
