'use client';

import { useMemo, useState } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { Toast } from '@/v3/ui';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import '@/v3/workspace/workspace.css';
import { PresenceAvatars } from '../PresenceAvatars';
import { useServiceUpdates } from '../useServiceUpdates';
import { d14Client } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/** D14 "Remote change arrives": the MC2 row tints, the toast names who changed it, the bar counts 4. */
export function D14RemoteChangeArrives() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const client = useMemo(() => d14Client(Date.now()), []);
  const [roles, setRoles] = useState(plan.keyRoles);
  const updates = useServiceUpdates({ channelId: plan.channelId, activities: plan.activities, client, toastMs: Infinity, pollMs: 300 });
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ServiceWorkspace
        plan={{ ...plan, keyRoles: roles }}
        title="Sunday Service"
        time="9:00 AM"
        sub="Sun 13 Dec · Manila · Main Auditorium"
        campus="Manila"
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        actions={actions}
        changes={updates.changes}
        flash={updates.flash}
        editing={updates.editing}
        headerTools={<PresenceAvatars people={updates.others} />}
        roleOptions={ROLE_OPTIONS}
        onChangeRole={(role, value) => setRoles((prev) => prev.map((r) => (r.role === role ? { ...r, value } : r)))}
      />
      {updates.toast ? <Toast>{updates.toast}</Toast> : null}
    </AppShell>
  );
}
