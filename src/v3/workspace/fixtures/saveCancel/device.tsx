'use client';

/**
 * Save and Cancel on a real device copy (issue 542): the offline workspace with the switch on, the browser's own
 * IndexedDB and tabs, and the shell's Sign out. `?person=` picks who is signed in. Saves are recorded, not sent.
 */
import { useEffect, useState } from 'react';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import '@/v3/offline/offline.css';
import '../../workspace.css';
import { SaveCancelProvider } from '@/v3/draft/switch';
import { OfflineWorkspace, type OfflineServer } from '@/v3/offline/OfflineWorkspace';
import { AppShell } from '@/v3/shell/AppShell';
import { FIXTURE_SONGS, fixtureActions, fixturePlan } from '../data';
import { answer, record } from './screens';

const PEOPLE: Record<number, string> = { 7: 'Mara Santos', 8: 'Paolo Reyes' };
const HISTORY = { recorded: false, reason: 'unchanged' } as const;

function Screen({ personId }: { personId: number }) {
  const [{ plan, server, host }] = useState(() => {
    const made = fixturePlan({ canEdit: true });
    const transport: OfflineServer = {
      saveField: async (input) => {
        record(`saveField ${input.field}`);
        return { status: 'saved', itemId: input.itemId, field: input.field, value: input.value, history: HISTORY };
      },
      actions: fixtureActions(made),
      applyBatch: async (ops) => {
        record('applyBatch');
        return { success: true, results: ops.map((op) => ({ opId: op.opId, result: { status: 'saved', itemId: 1, history: HISTORY } })) };
      },
      loadPlan: async () => made,
    };
    return {
      plan: made,
      server: transport,
      host: {
        identity: { personId, campus: 'Manila' },
        send: (input: Parameters<typeof answer>[1]) => {
          record('saveDraft');
          return answer('saved', input);
        },
      },
    };
  });
  const name = PEOPLE[personId] ?? 'Someone';
  return (
    <AppShell user={{ name, initials: name.slice(0, 2).toUpperCase(), campus: 'Manila', email: 'fixture@example.org' }} current="services">
      <OfflineWorkspace
        plan={plan}
        title="Sunday Service"
        sub="Sun 13 Dec · Manila"
        campus="Manila"
        songs={FIXTURE_SONGS}
        identity={host.identity}
        server={server}
        cachePlan={false}
        draft={host}
      />
    </AppShell>
  );
}

export function DeviceFixture() {
  // Read after mount, so the server render and the first paint agree.
  const [personId, setPersonId] = useState<number | null>(null);
  useEffect(() => setPersonId(Number(new URLSearchParams(window.location.search).get('person') ?? 7)), []);
  return personId === null ? null : (
    <SaveCancelProvider value>
      <Screen personId={personId} />
    </SaveCancelProvider>
  );
}
