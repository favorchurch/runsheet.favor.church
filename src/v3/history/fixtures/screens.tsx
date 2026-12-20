'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { MenuItem } from '@/v3/ui';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import '@/v3/workspace/workspace.css';
import { VersionHistory } from '../VersionHistory';
import { HISTORY_NOW, HISTORY_TIME_ZONE, RAW_HISTORY_ENTRIES, fixtureHistoryClient } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/** D10 and M40 "Version history": the planner's workspace with the history dialog open. */
export function D10VersionHistory({ raw = false }: { raw?: boolean } = {}) {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const client = useMemo(() => fixtureHistoryClient(raw ? RAW_HISTORY_ENTRIES : undefined), [raw]);
  const [open, setOpen] = useState(true);
  const [seen, setSeen] = useState(false);
  const moreItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setOpen(true) }],
    [],
  );
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ServiceWorkspace
        plan={plan}
        title="Sunday Service"
        time="9:00 AM"
        sub="Sun 13 Dec · Manila · Main Auditorium"
        campus="Manila"
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        actions={actions}
        changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
        moreItems={moreItems}
        roleOptions={ROLE_OPTIONS}
      />
      <VersionHistory
        open={open}
        onClose={() => setOpen(false)}
        plan={plan}
        client={client}
        now={HISTORY_NOW}
        timeZone={HISTORY_TIME_ZONE}
      />
    </AppShell>
  );
}

/** Runsheet#357: entries stored with database keys and HTML, shown readably. */
export function D10RawHistory() {
  return <D10VersionHistory raw />;
}
