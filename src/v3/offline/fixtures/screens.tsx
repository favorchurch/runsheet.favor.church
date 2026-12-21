'use client';

import { ArrowDownTrayIcon, ClockIcon, ShareIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import type { MenuItem } from '@/v3/ui';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import { saveUnsaved, siteStorage, unsavedKey } from '@/v3/sync/unsavedStore';
import '@/v3/workspace/workspace.css';
import '../offline.css';
import { OfflineWorkspace } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';
import type { OfflineDraft } from '../types';
import { FIXTURE_IDENTITY, accessDraft, failedDraft, fixtureServer, offlineDraft, reviewDraft, type FixtureServerMode } from './data';

/** Offline and reconciliation renders (SPEC section 9: M24 to M28). Fixture data only. */

const MARA = {
  name: 'Mara Santos',
  initials: 'MS',
  campus: 'Manila',
  email: 'mara.santos@example.org',
};
const SUNDAY_9 = {
  title: 'Sunday Service',
  time: '9:00 AM',
  sub: 'Sun 13 Dec · Manila · Main Auditorium',
  campus: 'Manila',
};

const icon = (Icon: typeof ShareIcon) => <Icon aria-hidden="true" className="v3-ic" />;
const MORE: MenuItem[] = [
  { id: 'share', label: 'Share', icon: icon(ShareIcon) },
  { id: 'pdf', label: 'Export PDF', icon: icon(ArrowDownTrayIcon) },
  { id: 'history', label: 'Version history', icon: icon(ClockIcon) },
  {
    id: 'delete-service',
    label: 'Delete runsheet',
    icon: icon(TrashIcon),
    danger: true,
    separatorBefore: true,
  },
];

function OfflineFixture({
  offline,
  mode = 'ok',
  draft,
  sheet = false,
}: {
  offline: boolean;
  mode?: FixtureServerMode;
  draft: (plan: ReturnType<typeof fixturePlan>) => OfflineDraft;
  sheet?: boolean;
}) {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const server = useMemo(() => fixtureServer(plan, mode), [plan, mode]);
  const store = useMemo(() => new OfflineStore(createMemoryArea()), []);
  const initialDraft = useMemo(() => draft(plan), [draft, plan]);
  const [seen, setSeen] = useState(false);
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <OfflineWorkspace
        plan={plan}
        {...SUNDAY_9}
        songs={FIXTURE_SONGS}
        identity={FIXTURE_IDENTITY}
        server={server}
        store={store}
        offline={offline}
        cachePlan={false}
        changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
        moreItems={MORE}
        roleOptions={ROLE_OPTIONS}
        initialDraft={initialDraft}
        initialSheet={sheet}
      />
    </AppShell>
  );
}

/** M24 "Offline, pending": three changes saved on this device, not synced. */
export function M24OfflinePending() {
  return <OfflineFixture offline mode="offline" draft={offlineDraft} />;
}

/** M25 "Reconnect strip": back online, three synced, three need a decision. */
export function M25ReconnectStrip() {
  return <OfflineFixture offline={false} draft={(plan) => reviewDraft(plan)} />;
}

/** M26 "Reconcile": Review offline changes, one of three decided. */
export function M26Reconcile() {
  return <OfflineFixture offline={false} draft={(plan) => reviewDraft(plan, { c1: 'mine' })} sheet />;
}

/** M27 "Reconcile failed": the decisions could not be synced; nothing was lost. */
export function M27ReconcileFailed() {
  return <OfflineFixture offline={false} mode="offline" draft={failedDraft} sheet />;
}

/** M28 "Access changed": edit access changed while offline; nothing was sent. */
export function M28AccessChanged() {
  return <OfflineFixture offline={false} mode="access" draft={accessDraft} sheet />;
}

export function U318UnsavedStrip() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const server = useMemo(() => fixtureServer(plan), [plan]);
  const store = useMemo(() => new OfflineStore(createMemoryArea()), []);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    saveUnsaved(siteStorage(), unsavedKey(318318, plan.channelId), [
      { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon' },
    ]);
    setReady(true);
  }, [plan.channelId]);
  if (!ready) return null;
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <OfflineWorkspace plan={plan} {...SUNDAY_9} songs={FIXTURE_SONGS} identity={{ personId: 318318, campus: 'MNL' }} server={server} store={store} offline={false} cachePlan={false} moreItems={MORE} roleOptions={ROLE_OPTIONS} />
    </AppShell>
  );
}
