'use client';

import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import '@/v3/arrival/runsheet/saved.css';
import { useState } from 'react';
import { toCachedServicePlan } from '@/v3/offline/store';
import type { CachedPlan } from '@/v3/offline/types';
import { AppShell } from '@/v3/shell/AppShell';
import { FIXTURE_SONGS, fixturePlan } from '@/v3/workspace/fixtures/data';
import { SavedRunsheet } from './SavedRunsheet';

const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila', email: 'rina.torres@example.org' };

// The Next.js development badge sits over the rail's account place. Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

/** A planner's copy, as the device keeps it, read at 9:41 AM today. */
function savedCopy(): CachedPlan {
  const plan = toCachedServicePlan(fixturePlan({ canEdit: true, name: 'Sunday Service // December 13, 2026 // 9:00 AM' }));
  const readAt = new Date();
  readAt.setHours(9, 41, 0, 0);
  return { personId: 1, campus: 'MNL', channelId: plan.channelId, plan, title: 'Sunday Service', sub: '', songs: FIXTURE_SONGS, confirmedAt: readAt.toISOString() };
}

function Frame({ running, failed }: { running?: boolean; failed?: boolean }) {
  const [copy] = useState(savedCopy);
  return (
    <AppShell user={USER} rosterCount={1} current="services">
      <style>{HIDE_DEV_BADGE}</style>
      <SavedRunsheet copy={copy} entry="link" running={running} failed={failed} />
    </AppShell>
  );
}

export const SavedRunsheetView = () => <Frame />;
export const SavedRunningRunsheetView = () => <Frame running />;
export const SavedFailedRunsheetView = () => <Frame running failed />;
