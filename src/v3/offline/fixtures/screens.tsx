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
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import '@/v3/workspace/workspace.css';
import '../offline.css';
import { OfflineWorkspace } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';
import { FIXTURE_IDENTITY, fixtureServer } from './data';

/** Offline renders (SPEC section 9). Fixture data only. */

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

/** Reading a runsheet with no connection: the kept copy, its strip and the change bar. `offline` unset follows the browser. */
function ReadingFixture({ offline }: { offline?: boolean }) {
  const plan = useMemo(() => fixturePlan({ canEdit: false }), []);
  const server = useMemo(() => fixtureServer(plan), [plan]);
  const store = useMemo(() => new OfflineStore(createMemoryArea()), []);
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
      />
    </AppShell>
  );
}

/** M24 "Offline": reading what was last confirmed. */
export function M24OfflineReading() {
  return <ReadingFixture offline />;
}

/** M24 with the browser's own connection state: the strip comes and goes with it. */
export function M24ConnectionReading() {
  return <ReadingFixture />;
}

const PERSON = { personId: 318318, campus: 'MNL' };

/** U318: a text an earlier version kept on this device is offered once, with the runsheet's draft. */
export function U318UnsavedKept() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const server = useMemo(() => fixtureServer(plan), [plan]);
  const store = useMemo(() => new OfflineStore(createMemoryArea()), []);
  const draft = useMemo<DraftHost>(() => ({ identity: PERSON, send: () => Promise.reject(new Error('Fixture: nothing is saved.')) }), []);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    saveUnsaved(siteStorage(), unsavedKey(PERSON.personId, plan.channelId), [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon' }]);
    setReady(true);
  }, [plan.channelId]);
  if (!ready) return null;
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <OfflineWorkspace plan={plan} {...SUNDAY_9} songs={FIXTURE_SONGS} identity={PERSON} server={server} store={store} offline={false} cachePlan={false} moreItems={MORE} roleOptions={ROLE_OPTIONS} draft={draft} />
    </AppShell>
  );
}
