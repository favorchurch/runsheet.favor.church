'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { VersionHistory } from '@/v3/history';
import { fixtureHistoryClient } from '@/v3/history/fixtures/data';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import '@/v3/sync/sync.css';
import { Toast, type MenuItem } from '@/v3/ui';
import { moveTo } from '@/v3/workspace/reorder';
import { retime } from '@/v3/workspace/model';
import { ReorderingContext } from '@/v3/workspace/workspaceContext';
import { CHANGE_AWARENESS_ON, ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import '@/v3/workspace/workspace.css';
import { PresenceAvatars } from '../PresenceAvatars';
import { useServiceUpdates } from '../useServiceUpdates';
import { d14Client, remoteMoveClient } from './data';

/** In-memory saveField for the fixture: every save is confirmed and nothing leaves the browser. */
const fixtureSave: FieldSaveTransport = async (request): Promise<SaveFieldResult> => ({
  status: 'saved',
  itemId: request.itemId,
  field: request.field,
  value: request.value,
  history: { recorded: false, reason: 'unconfigured' },
});

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/**
 * D14 "Remote change arrives": MC2 gets its dot and change line, the toast names who changed it, the
 * bar counts 4. Nothing tints and no row moves (SPEC 14.9). reveal scrolls that activity under the
 * header (MG-17).
 */
export function D14RemoteChangeArrives({ reveal, order, done }: { reveal?: number; order?: 'remote-move'; done?: boolean } = {}) {
  const base = useMemo(() => fixturePlan({ canEdit: true }), []);
  // MG-15, MG-16: Hannah's move of Just A Minute reaches the plan once the order is being rearranged.
  const moved = useMemo(() => ({ ...base, activities: retime(moveTo(base.activities, 9, 8), base.serviceStartMinutes) }), [base]);
  const [remote, setRemote] = useState(false);
  const plan = remote ? moved : base;
  const actions = useMemo(() => fixtureActions(base), [base]);
  const client = useMemo(() => (order === 'remote-move' ? remoteMoveClient(Date.now()) : d14Client(Date.now())), [order]);
  const [roles, setRoles] = useState(plan.keyRoles);
  // As on the real route: while the order is rearranged the toast for someone else's change waits (SPEC 14.9).
  const [reordering, setReordering] = useState(false);
  const updates = useServiceUpdates({ channelId: plan.channelId, activities: plan.activities, client, toastMs: Infinity, pollMs: 300, hold: reordering });
  useEffect(() => {
    if (order !== 'remote-move') return;
    const click = (find: () => HTMLElement | undefined) => () => find()?.click();
    const timers = [
      window.setTimeout(click(() => document.querySelector<HTMLElement>('.v3-ws-top button[aria-label="More actions"]') ?? undefined), 900),
      window.setTimeout(click(() => [...document.querySelectorAll<HTMLElement>('[role="menuitem"], .v3-opt')].find((el) => el.textContent?.trim() === 'Reorder activities')), 1100),
      window.setTimeout(() => setRemote(true), 1400),
      ...(done ? [window.setTimeout(click(() => document.querySelector<HTMLElement>('.v3-wsbar-done') ?? undefined), 1800)] : []),
    ];
    return () => timers.forEach(window.clearTimeout);
  }, [order, done]);
  // T11's editing props sit alongside the awareness ones, as on the real route; T21's bar holds the
  // presence beside the Timeline / Bulk edit switch.
  const editing = useActivityEditing({ plan, save: fixtureSave, songs: FIXTURE_SONGS, savedAt: '9:46 AM', offline: false });
  const historyClient = useMemo(() => fixtureHistoryClient(), []);
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (reveal === undefined) return;
    const timer = window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-flip="a${reveal}"]`);
      const header = document.querySelector<HTMLElement>('.v3-ws-top')?.offsetHeight ?? 0;
      if (row) window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY - header);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [reveal]);
  const moreItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setHistoryOpen(true) }],
    [],
  );
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ReorderingContext.Provider value={setReordering}>
      <ServiceWorkspace
        plan={{ ...plan, keyRoles: roles }}
        title="Sunday Service"
        time="9:00 AM"
        sub="Sun 13 Dec · Manila · Main Auditorium"
        campus="Manila"
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        actions={actions}
        {...editing}
        changes={updates.changes}
        flash={CHANGE_AWARENESS_ON}
        editing={updates.editing}
        presence={<PresenceAvatars people={updates.others} />}
        moreItems={moreItems}
        roleOptions={ROLE_OPTIONS}
        onChangeRole={(role, value) => setRoles((prev) => prev.map((r) => (r.role === role ? { ...r, value } : r)))}
      />
      </ReorderingContext.Provider>
      {updates.toast ? <Toast>{updates.toast}</Toast> : null}
      <VersionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} plan={plan} client={historyClient} />
    </AppShell>
  );
}

/** MG-17 "Remote change while reading, quiet": MC1 is the first row under the header, so it does not move. */
export function MG17RemoteChangeQuiet() {
  return <D14RemoteChangeArrives reveal={ACT.fastSongs + 1} />;
}

/**
 * MG-15 "Remote update held while reordering": More, Reorder activities, then Hannah's move reaches the plan. The bar
 * says "1 update waiting" and the order has not moved under the planner.
 */
export function MG15RemoteHeldWhileReordering() {
  return <D14RemoteChangeArrives order="remote-move" />;
}

/** MG-16 "Remote update applied after Done": Just A Minute is before MC2, with its dot and the toast. */
export function MG16RemoteAppliedAfterDone() {
  return <D14RemoteChangeArrives order="remote-move" done reveal={ACT.fastSongs} />;
}
