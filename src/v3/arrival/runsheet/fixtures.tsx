'use client';

import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import '@/v3/arrival/runsheet/saved.css';
import '@/v3/recovery/recovery.css';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { fixtureServer } from '@/v3/offline/fixtures/data';
import { OfflineSupport, whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { OfflineWorkspace } from '@/v3/offline/OfflineWorkspace';
import { getOfflineStore, toCachedServicePlan } from '@/v3/offline/store';
import type { CachedPlan } from '@/v3/offline/types';
import { prepEvent } from '@/v3/prep/model';
import { UpdateToast } from '@/v3/recovery/UpdatePrompt';
import { AppShell } from '@/v3/shell/AppShell';
import { saveUnsaved, siteStorage, unsavedKey } from '@/v3/sync/unsavedStore';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { workspaceHeading } from '@/v3/workspace/heading';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { WorkspaceError, WorkspaceNoAccess, WorkspaceSkeleton } from '@/v3/workspace/states';
import { RunsheetArrived, RunsheetReadFailed, RunsheetStage } from './RunsheetStage';
import { SavedRunsheet } from './SavedRunsheet';

const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila', email: 'rina.torres@example.org' };
const NAME = 'Sunday Service // December 13, 2026 // 9:00 AM';

// The Next.js development badge sits over the rail's account place. Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

/** A copy on the device, read at 9:41 AM today. A planner's unless `canEdit` is off. */
function savedCopy(canEdit = true): CachedPlan {
  const plan = toCachedServicePlan(fixturePlan({ canEdit, name: NAME }));
  const readAt = new Date();
  readAt.setHours(9, 41, 0, 0);
  return { personId: 1, campus: 'MNL', channelId: plan.channelId, plan, title: 'Sunday Service', sub: '', songs: FIXTURE_SONGS, confirmedAt: readAt.toISOString() };
}

function Shell({ children, confirmed }: { children: ReactNode; confirmed?: { personId: number; accessStamp: string } }) {
  return (
    <AppShell user={USER} rosterCount={1} current="services" confirmed={confirmed as never}>
      <style>{HIDE_DEV_BADGE}</style>
      {children}
    </AppShell>
  );
}

function Frame({ running, failed, offline, viewer, readAt, outdated }: { running?: boolean; failed?: boolean; offline?: boolean; viewer?: boolean; readAt?: Date; outdated?: boolean }) {
  const [copy] = useState(() => ({ ...savedCopy(!viewer), ...(readAt ? { confirmedAt: readAt.toISOString() } : {}) }));
  return (
    <Shell>
      <SavedRunsheet copy={copy} entry="link" running={running} failed={failed} offline={offline} />
      {outdated ? <UpdateToast onReload={() => undefined} /> : null}
    </Shell>
  );
}

export const SavedRunsheetView = () => <Frame />;
export const SavedViewerRunsheetView = () => <Frame viewer />;
/** No connection, before the service. */
export const SavedOfflineRunsheetView = () => <Frame offline />;
export const SavedViewerOfflineRunsheetView = () => <Frame viewer offline />;
/** The saved copy in a tab from an older version, with its reload offer (issue 623). */
export const SavedOutdatedRunsheetView = () => <Frame outdated />;
export const SavedFailedOutdatedRunsheetView = () => <Frame running failed outdated />;
/** A copy read the day before the service, so its label says which day. */
export const SavedEarlierRunsheetView = () => <Frame readAt={new Date(2026, 11, 12, 9, 41)} />;
export const SavedRunningRunsheetView = () => <Frame running />;
export const SavedFailedRunsheetView = () => <Frame running failed />;
export const SavedViewerRunningRunsheetView = () => <Frame viewer running />;
export const SavedViewerFailedRunsheetView = () => <Frame viewer running failed />;

// 7:00 in Manila the day before the service (on the day itself the fresh runsheet adds the campus time line,
// which no saved copy works out), and 9:47 during it.
const BEFORE = new Date('2026-12-11T23:00:00.000Z');
const DURING = new Date('2026-12-13T01:47:00.000Z');

export const FreshRunningRunsheetView = () => <FreshRunsheetView running />;
export const FreshViewerRunsheetView = () => <FreshRunsheetView viewer />;

/** The fresh runsheet that takes the saved one's place, for comparing where things sit. */
export function FreshRunsheetView({ running, viewer }: { running?: boolean; viewer?: boolean }) {
  const plan = useMemo(() => fixturePlan({ canEdit: !viewer, name: NAME }), [viewer]);
  const actions = useMemo(() => (plan.canEdit ? fixtureActions(plan) : undefined), [plan]);
  const schedule = serviceSchedule(plan.name);
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit: plan.canEdit,
    schedule,
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock: readCampusClock(running ? DURING : BEFORE, schedule.timeZone),
    frozenClock: true,
  });
  return (
    <Shell>
      <ServiceWorkspace
        live={live}
        plan={plan}
        {...workspaceHeading(plan.name, plan.subtitle, schedule)}
        campus={schedule.campusName}
        songs={FIXTURE_SONGS}
        actions={actions}
        prep={prepEvent(plan.name, schedule)}
        // The Cards and Table switch, as the real route gives everyone.
        layout="timeline"
        onLayoutChange={() => undefined}
        renderBulk={() => null}
      />
    </Shell>
  );
}

const PERSON = { personId: 1, accessStamp: 'fixture' };
const DRAFT_PERSON = { personId: 1, campus: 'MNL' };

/** The page's answer once it is in, with an unsaved offline change waiting on the device. */
function FreshWithDraft({ channelId }: { channelId: number }) {
  const plan = useMemo(() => fixturePlan({ canEdit: true, name: NAME, channelId }), [channelId]);
  const server = useMemo(() => fixtureServer(plan), [plan]);
  const draft = useMemo<DraftHost>(() => ({ identity: DRAFT_PERSON, send: () => Promise.reject(new Error('Fixture: nothing is saved.')) }), []);
  const schedule = serviceSchedule(plan.name);
  return (
    <OfflineWorkspace
      plan={plan}
      {...workspaceHeading(plan.name, plan.subtitle, schedule)}
      songs={FIXTURE_SONGS}
      identity={DRAFT_PERSON}
      server={server}
      offline={false}
      cachePlan={false}
      draft={draft}
    />
  );
}

type Answer = 'no-access' | 'rock-error' | 'draft';

/**
 * The real stage over this browser's device store: the saved copy shows, and after a moment the page answers.
 * No access and a deleted runsheet give the same screen, and both delete the copy.
 */
function Answered({ answer }: { answer: Answer }) {
  const [copy] = useState(savedCopy);
  const [kept, setKept] = useState(false);
  const [answered, setAnswered] = useState(false);
  const refused = useMemo(() => [copy.channelId], [copy]);

  useEffect(() => {
    if (answer === 'draft') {
      saveUnsaved(siteStorage(), unsavedKey(PERSON.personId, copy.channelId), [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon' }]);
    }
    void whenDeviceClaimed(PERSON.personId)
      .then(getOfflineStore)
      .then((store) => store.savePlan({ personId: PERSON.personId, campus: 'MNL' }, { ...copy, stamp: PERSON.accessStamp }))
      .then(() => setKept(true));
  }, [answer, copy]);
  useEffect(() => {
    if (!kept) return;
    const timer = window.setTimeout(() => setAnswered(true), 1_500);
    return () => window.clearTimeout(timer);
  }, [kept]);

  let page: ReactNode = <WorkspaceSkeleton />;
  if (answered && answer === 'no-access') {
    page = (
      <RunsheetArrived refused={refused}>
        <WorkspaceNoAccess />
      </RunsheetArrived>
    );
  } else if (answered && answer === 'rock-error') {
    page = (
      <RunsheetReadFailed>
        <WorkspaceError />
      </RunsheetReadFailed>
    );
  } else if (answered) {
    page = (
      <RunsheetArrived>
        <FreshWithDraft channelId={copy.channelId} />
      </RunsheetArrived>
    );
  }
  return (
    <Shell confirmed={PERSON}>
      <OfflineSupport personId={PERSON.personId} />
      {kept ? <RunsheetStage channelId={copy.channelId}>{page}</RunsheetStage> : null}
    </Shell>
  );
}

export const NoAccessRunsheetView = () => <Answered answer="no-access" />;
export const DeletedRunsheetView = () => <Answered answer="no-access" />;
export const RockErrorRunsheetView = () => <Answered answer="rock-error" />;
export const DraftOfferedRunsheetView = () => <Answered answer="draft" />;
