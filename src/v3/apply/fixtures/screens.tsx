'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import '@/v3/actions/actions.css';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { PresenceAvatars } from '@/v3/awareness/PresenceAvatars';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import '@/v3/sync/sync.css';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import '@/v3/workspace/workspace.css';
import '../apply.css';
import { ApplySheet } from '../ApplySheet';
import type { ApplyController } from '../controller';
import { ApplyContext, useApplyController } from '../useApply';
import { afterSaves, fixtureClient, sceneChanges, snapshotOf, type SceneChange, type SceneId } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
const PRESENCE = ['Paolo Reyes', 'Hannah Lim'].map((displayName, index) => ({
  channelId: 2291,
  personId: 102 + index,
  displayName,
  mode: 'viewing' as const,
  editingItemId: null,
  lastHeartbeatAt: '',
  expiresAt: '',
}));
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const saveFixture: FieldSaveTransport = async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: HISTORY });

interface Service {
  channelId: number;
  time: string;
  short: string;
  date: string;
  dateKey: string;
  day: string;
  start: number;
}
const SUN_9: Service = { channelId: 2291, time: '9:00 AM', short: '9AM', date: 'Sun 13 Dec', dateKey: '2026-12-13', day: 'December 13', start: 8 * 60 };
const SUN_4: Service = { ...SUN_9, channelId: 2293, time: '4:00 PM', short: '4PM', start: 15 * 60 };
const NEXT_WEEK: Service = { ...SUN_9, channelId: 2300, date: 'Sun 20 Dec', dateKey: '2026-12-20', day: 'December 20' };

/** 7:15 before the 9AM service, 9:47 during it, 11:20 after it. */
const CLOCK_MINUTES: Partial<Record<SceneId, number>> = { live: 9 * 60 + 47, phases: 11 * 60 + 20 };

/** The scene's saves, confirmed through the same wrappers the real workspace's saves go through. */
async function confirmSaves(apply: ApplyController, changes: readonly SceneChange[], addsOne: boolean) {
  const save = apply.wrapSave(saveFixture);
  const actions = apply.wrapActions({
    ...fixtureActions({ activities: [] }),
    deleteActivity: async ({ itemId }) => {
      const change = changes.find((one) => one.itemId === itemId && 'delete' in one);
      return { status: 'saved', itemId, history: HISTORY, restore: snapshotOf(change && 'delete' in change ? change.delete.title : '') };
    },
  });
  for (const change of changes) {
    if ('delete' in change) await actions.deleteActivity({ itemId: change.itemId });
    else await save({ itemId: change.itemId, field: change.field, baseValue: change.from, value: change.to });
  }
  if (addsOne) await actions.addActivity({ afterItemId: ACT.wrapUp, title: 'Closing prayer' });
}

/** Plays the scene: the saves, then the sheet as far as the scene shows it. */
function useScene(apply: ApplyController, scene: SceneId, mark: string) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const until = (ready: () => boolean) =>
      new Promise<void>((resolve) => {
        if (ready()) return resolve();
        const stop = apply.subscribe(() => {
          if (!ready()) return;
          stop();
          resolve();
        });
      });
    // The browser checks wait for this mark: the scene has been played as far as it goes.
    const played = () => document.documentElement.setAttribute('data-apply-scene', mark);
    const play = async () => {
      await confirmSaves(apply, sceneChanges(scene), scene === 'long');
      await until(() => apply.getSnapshot().targets.length > 0);
      if (scene === 'dismissed') apply.dismiss();
      if (['timeline', 'bulk-edit', 'compare', 'live', 'one-change', 'other-day', 'offline', 'viewer', 'dismissed'].includes(scene)) return played();
      apply.open();
      if (scene === 'loading') return played();
      await until(() => apply.getSnapshot().sheet?.phase !== 'reading');
      const sheet = apply.getSnapshot().sheet;
      if (!sheet) return;
      if (scene === 'unticked') {
        apply.tickTarget(2293, false);
        apply.tickRow(`${ACT.mc2}:ACTIVITYTITLE`, false);
      }
      if (scene === 'nothing-ticked') {
        sheet.targets.forEach((target) => apply.tickTarget(target.channelId, false));
        sheet.rows.forEach((row) => apply.tickRow(row.key, false));
      }
      // An apply that is never answered is still on its way when the scene is read.
      const applying = scene === 'applying' || scene === 'applied' || scene === 'failed' ? apply.apply() : undefined;
      if (scene !== 'applying') await applying;
      played();
    };
    void play();
  }, [apply, scene, mark]);
}

export interface ApplyScreenProps {
  scene: SceneId;
  /** What data-apply-scene says once played, when the fixture is not named for its scene. */
  mark?: string;
  /** The activity editor open on Sermon. */
  editor?: boolean;
}

function Workspace({ scene, mark = scene, editor }: ApplyScreenProps) {
  const service = scene === 'phases' ? SUN_4 : scene === 'other-day' ? NEXT_WEEK : SUN_9;
  const canEdit = scene !== 'viewer';
  const offline = scene === 'offline';
  const busy = service === SUN_9 && canEdit && !offline;

  const plan = useMemo(() => {
    const base = fixturePlan({
      canEdit,
      channelId: service.channelId,
      startMinutes: service.start,
      entitled: busy,
      name: `MNL Sunday Service // ${service.day}, 2026 // ${service.short}`,
    });
    return { ...base, activities: afterSaves(base.activities, sceneChanges(scene), service.start) };
  }, [canEdit, service, busy, scene]);

  const client = useMemo(() => fixtureClient(scene), [scene]);
  const apply = useApplyController(plan.channelId, client);
  apply.setSource(plan, FIXTURE_SONGS);
  const actions = useMemo(() => (canEdit ? apply.wrapActions(fixtureActions(plan)) : undefined), [apply, canEdit, plan]);
  const save = useMemo(() => apply.wrapSave(saveFixture), [apply]);
  const editing = useActivityEditing({
    plan,
    save,
    songs: FIXTURE_SONGS,
    savedAt: '9:46 AM',
    offline,
    initial: { layout: scene === 'bulk-edit' ? 'bulk' : undefined, editingId: editor ? ACT.sermon : undefined },
  });
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const live = useLiveService({
    serviceId: service.channelId,
    canEdit,
    schedule: { dateKey: service.dateKey, timeZone: 'Asia/Manila', campusName: 'Manila' },
    window: span,
    clock: { dateKey: '2026-12-13', minutes: CLOCK_MINUTES[scene] ?? 7 * 60 + 15 },
    frozenClock: true,
    initialEditing: scene === 'live',
  });
  const api = useMemo(() => fixtureServiceApi(), []);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline, initial: scene === 'compare' ? [2292] : undefined });
  useScene(apply, scene, mark);

  return (
    <ApplyContext.Provider value={apply}>
      <ServiceActionsHost
        plan={plan}
        api={api}
        time={service.time}
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        offline={offline}
        navigate={() => undefined}
        readFirst={live.readFirst}
      >
        {(parts) => (
          <ServiceWorkspace
            plan={plan}
            title="Sunday Service"
            time={service.time}
            date={service.date}
            sub="Manila · Main Auditorium"
            savedAt="9:46 AM"
            songs={FIXTURE_SONGS}
            actions={actions}
            offline={offline}
            roleOptions={ROLE_OPTIONS}
            {...editing}
            entry="link"
            live={live}
            compare={compare}
            presence={busy ? <PresenceAvatars people={PRESENCE} /> : undefined}
            changes={busy && scene !== 'bulk-edit' ? fixtureChanges(() => undefined) : undefined}
            editing={busy ? { [ACT.sermon]: 'Paolo Reyes' } : undefined}
            headerTools={parts.headerTools}
            moreItems={parts.moreItems}
          />
        )}
      </ServiceActionsHost>
      <ApplySheet apply={apply} />
    </ApplyContext.Provider>
  );
}

export function ApplyScreen(props: ApplyScreenProps) {
  // An editor open on the first commit pushes its history entry before the app router marks entries, so
  // going back to it (closing the sheet over it) would reload the page: it opens one commit later.
  const [shown, setShown] = useState(!props.editor);
  useEffect(() => setShown(true), []);
  return (
    <AppShell user={props.scene === 'viewer' ? BEA : MARA} rosterCount={1} current="services">
      {shown ? <Workspace {...props} /> : null}
    </AppShell>
  );
}
