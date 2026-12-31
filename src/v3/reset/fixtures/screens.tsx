'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import '@/v3/actions/actions.css';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { PresenceAvatars } from '@/v3/awareness/PresenceAvatars';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { HISTORY_ENTRIES, HISTORY_NOW, HISTORY_TIME_ZONE, fixtureHistoryClient } from '@/v3/history/fixtures/data';
import { VersionHistory } from '@/v3/history/VersionHistory';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { fixturePrepClient } from '@/v3/prep/fixtures/client';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import type { MenuItem } from '@/v3/ui';
import { FIXTURE_SONGS, fixtureActions, fixtureChanges } from '@/v3/workspace/fixtures/data';
import { retime } from '@/v3/workspace/model';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import '@/v3/workspace/workspace.css';
import { ResetSheet } from '../ResetSheet';
import { ResetContext, useReset } from '../useReset';
import { fakeResetServer, type FakeResetOptions, type FakeResetServer } from './fakeServer';
import { readAt, sectionTemplateRows, templateRows } from './rows';

/**
 * Issue 309 renders for /dev/v3/R309-reset*: Sunday 9:00 AM over a made-up Rock that lives in this tab, so a reset
 * that stopped is still there after a reload. `window.resetServer` lets the browser checks change it from outside.
 */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const TODAY = '2026-12-13';
const PRESENCE = [
  { channelId: 2291, personId: 102, displayName: 'Paolo Reyes', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
  { channelId: 2291, personId: 103, displayName: 'Hannah Lim', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
];

export interface ResetScene {
  id: string;
  /** The confirm sheet is open from the start. */
  open?: boolean;
  next?: FakeResetOptions['next'];
  editing?: boolean;
  live?: boolean;
  offline?: boolean;
  viewer?: boolean;
  /** The runsheet on screen is a template itself. */
  isTemplate?: boolean;
  template?: 'none' | 'sections';
}

declare global {
  interface Window {
    resetServer?: FakeResetServer;
  }
}

function Workspace({ scene }: { scene: ResetScene }) {
  const base = useMemo(() => sourcePlan(!scene.viewer), [scene.viewer]);
  const [server] = useState(() =>
    fakeResetServer({
      rows: base.activities,
      template: scene.template === 'none' ? null : { name: 'Sunday Service', rows: scene.template === 'sections' ? sectionTemplateRows() : templateRows(base.activities[0]) },
      next: scene.next,
      editing: scene.editing ? { name: 'Paolo Reyes', activity: 'Sermon' } : null,
      delayMs: 400,
      store: { load: () => window.sessionStorage.getItem(scene.id), save: (text) => window.sessionStorage.setItem(scene.id, text) },
    }),
  );
  useEffect(() => {
    window.resetServer = server;
  }, [server]);

  const [{ rows, reads }, setRead] = useState(() => ({ rows: server.rows(), reads: 0 }));
  const plan = useMemo(
    () => ({ ...base, sectionsEnabled: true as const, loadedAt: readAt(base.loadedAt, reads), activities: retime(rows, base.serviceStartMinutes) }),
    [base, rows, reads],
  );
  const songs = useMemo(() => Object.fromEntries(rows.map(({ id }) => [id, FIXTURE_SONGS[server.standsFor(id)] ?? []])), [rows, server]);
  const offline = Boolean(scene.offline);
  const actions = useMemo(() => (plan.canEdit ? fixtureActions(plan) : undefined), [plan]);
  const editing = useActivityEditing({
    plan,
    save: async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: { recorded: false, reason: 'unconfigured' } }),
    songs,
    savedAt: '9:46 AM',
    offline,
  });
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit: plan.canEdit,
    schedule: { dateKey: scene.isTemplate ? null : TODAY, timeZone: 'Asia/Manila', campusName: 'Manila', ...(scene.isTemplate ? { template: true } : {}) },
    window: useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]),
    clock: { dateKey: TODAY, minutes: scene.live ? 9 * 60 + 47 : 7 * 60 + 15 },
    frozenClock: true,
    initialEditing: true,
  });
  const [unsaved, setUnsaved] = useState(false);
  const { reset } = useReset({
    channelId: plan.channelId,
    connect: () => server.client,
    enabled: plan.canEdit && !scene.isTemplate,
    offline,
    unsaved,
    onChanged: () => setRead((was) => ({ rows: server.rows(), reads: was.reads + 1 })),
  });
  // An open sheet is a history entry: it waits until the app router has marked the one it stands on.
  useEffect(() => {
    if (!scene.open || !reset) return;
    const timer = window.setInterval(() => {
      if (!window.history.state?.__NA) return;
      window.clearInterval(timer);
      if (reset.getSnapshot().sheet === null) void reset.ask();
    }, 50);
    return () => window.clearInterval(timer);
  }, [scene.open, reset]);

  const prep = useMemo(() => ({ event: 9 * 60, dateKey: TODAY, client: fixturePrepClient({ start: 8 * 60, event: 9 * 60 }) }), []);
  const api = useMemo(() => fixtureServiceApi(), []);
  const history = useMemo(() => ({ ...fixtureHistoryClient(), listChanges: async () => fixtureHistoryClient([...server.entries(), ...HISTORY_ENTRIES]).listChanges(plan.channelId) }), [server, plan.channelId]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setHistoryOpen(true) }],
    [],
  );
  const untouched = server.entries().length === 0;
  const [seen, setSeen] = useState(false);

  return (
    <ResetContext.Provider value={reset}>
      <ServiceActionsHost
        plan={plan}
        api={api}
        time="9:00 AM"
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        offline={offline}
        navigate={() => undefined}
        extraItems={plan.canEdit ? historyItems : undefined}
        readFirst={live.readFirst}
        unsaved={unsaved}
      >
        {(parts) => (
          <ServiceWorkspace
            plan={plan}
            title="Sunday Service"
            time={scene.isTemplate ? undefined : '9:00 AM'}
            date={scene.isTemplate ? undefined : 'Sun 13 Dec'}
            sub="Manila · Main Auditorium"
            savedAt="9:46 AM"
            songs={songs}
            actions={actions}
            offline={offline}
            {...editing}
            entry="link"
            live={live}
            presence={plan.canEdit ? <PresenceAvatars people={PRESENCE} /> : undefined}
            compare={scene.isTemplate ? undefined : parts.compare}
            changes={untouched && !seen && plan.canEdit ? fixtureChanges(() => setSeen(true)) : undefined}
            editing={scene.editing ? { 11: 'Paolo Reyes' } : undefined}
            headerTools={parts.headerTools}
            moreItems={parts.moreItems}
            prep={prep}
            onDraftChange={setUnsaved}
          />
        )}
      </ServiceActionsHost>
      <VersionHistory
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        plan={plan}
        client={history}
        readFirst={live.readFirst}
        putBack={reset?.history}
        now={HISTORY_NOW}
        timeZone={HISTORY_TIME_ZONE}
      />
      {reset ? <ResetSheet reset={reset} live={live.phase === 'running'} now={FIXTURE_NOW} /> : null}
    </ResetContext.Provider>
  );
}

export function R309Reset({ scene }: { scene: ResetScene }) {
  // The made-up Rock is in the browser alone, so the scene is drawn there.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      {ready ? <Workspace scene={scene} /> : null}
    </AppShell>
  );
}
