'use client';

import { useEffect, useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { OfflinePage } from '@/v3/offline/OfflinePage';
import '@/v3/offline/offline.css';
import { getOfflineStore } from '@/v3/offline/store';
import { PageErrorView } from '@/v3/recovery/ErrorScreens';
import '@/v3/recovery/recovery.css';
import { VOLUNTEER } from '@/v3/roster/fixtures';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { WorkspaceNoAccess } from '@/v3/workspace/states';
import '@/v3/workspace/workspace.css';

const BEA = { personId: 101, campus: 'MNL' };
/** The list only shows each runsheet's heading, so the plan itself stays empty. */
const EMPTY_PLAN = { keyRoles: [], columns: [], items: [] } as unknown as ServicePlan;
const KEPT = [
  { channelId: 4101, title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', confirmedAt: '2026-12-13T01:46:00.000Z' },
  { channelId: 4102, title: 'Sunday Service', time: '11:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', confirmedAt: '2026-12-13T01:31:00.000Z' },
];

/** The live Offline page, after two runsheets were opened online: the page reads them back from this browser's own store. */
export function TutorialOfflinePage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void (async () => {
      const store = await getOfflineStore();
      await store.clear();
      await store.ensureIdentity(BEA.personId);
      for (const kept of KEPT) await store.savePlan(BEA, { ...kept, songs: {}, plan: EMPTY_PLAN });
      setReady(true);
    })();
  }, []);
  return (
    <AppShell user={VOLUNTEER} connectAi current={null}>
      {ready ? <OfflinePage /> : null}
    </AppShell>
  );
}

export const TutorialPageError = () => (
  <AppShell user={VOLUNTEER} connectAi current="services">
    <PageErrorView digest="2847193056" onRetry={() => undefined} />
  </AppShell>
);

export const TutorialNoAccess = () => (
  <AppShell user={VOLUNTEER} connectAi current="services">
    <WorkspaceNoAccess />
  </AppShell>
);
