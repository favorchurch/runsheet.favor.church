'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import { PresenceAvatars } from '@/v3/awareness/PresenceAvatars';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow, type ServiceSchedule } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import '@/v3/sync/sync.css';
import type { MenuItem } from '@/v3/ui';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import '@/v3/workspace/workspace.css';
import '../actions.css';
import { ServiceActionsHost } from '../ServiceActions';
import type { CopyFromApi, ServiceActionsApi } from '../types';
import { copyFromServer, herePlan, type CopyFromServer } from './copyFromServer';
import { FIXTURE_NOW } from './data';

/**
 * Issue 543 A renders (/dev/v3/F543-a*): Sunday 13 December 2026, 7:15 AM Manila, copying in from 6 December.
 * Each scene is reached by the presses a person makes; nothing leaves the browser.
 */

export type CopyScene =
  | 'a'
  | 'menu'
  | 'menu-unsaved'
  | 'menu-offline'
  | 'menu-viewer'
  | 'service'
  | 'service-loading'
  | 'service-error'
  | 'service-none'
  | 'rows'
  | 'rows-loading'
  | 'rows-error'
  | 'review'
  | 'review-live'
  | 'busy'
  | 'part';

const PICKED = ['Fast Songs', 'Slow Songs', 'Baptism Video', 'Prayer for Families', 'Sermon'];
const MANILA: ServiceSchedule = { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' };
const PEOPLE = {
  planner: { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' },
  viewer: { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' },
};
const PRESENCE = [
  { channelId: 2291, personId: 102, displayName: 'Paolo Reyes', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
  { channelId: 2291, personId: 103, displayName: 'Hannah Lim', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
];
const never = () => new Promise<never>(() => undefined);

/** The server as the scene needs it: waiting or failing where the picture shows that. */
function sceneServer(scene: CopyScene): CopyFromServer {
  const server = copyFromServer({
    here: herePlan(scene !== 'menu-viewer'),
    failOn: scene === 'part' ? 'Sermon' : undefined,
    ...(scene === 'service-none' ? { sources: [] } : {}),
  });
  const api: ServiceActionsApi & CopyFromApi = server.api;
  const failed = { success: false as const, error: 'Rock did not answer.' };
  if (scene === 'service-loading') api.listCopySources = never;
  if (scene === 'service-error') api.listCopySources = async () => failed;
  if (scene === 'rows-loading') api.loadCopySource = never;
  if (scene === 'rows-error') api.loadCopySource = async () => failed;
  if (scene === 'busy') api.applyCopyFrom = never;
  return server;
}

type Press = () => HTMLElement | undefined;
const find = (selector: string, text?: string): Press => () =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !text || el.textContent?.includes(text));
const button = (name: string): Press => () => [...document.querySelectorAll<HTMLElement>('button')].find((el) => el.textContent?.trim() === name);
const box = (text: string): Press => () => find('.v3-act-check', text)()?.querySelector('input') ?? undefined;

/** The presses that lead to a scene. */
function presses(scene: CopyScene): Press[] {
  if (scene === 'a') return [];
  const menu = [find('.v3-ws-top button[aria-label="More actions"]')];
  if (scene.startsWith('menu')) return menu;
  const sheet = [...menu, find('[role="menuitem"]', 'Copy rows from another service')];
  if (scene.startsWith('service')) return sheet;
  const rows = [...sheet, find('.v3-act-cf-g button', '9:00 AM · Sun 6 Dec')];
  if (scene === 'rows-loading' || scene === 'rows-error') return rows;
  const picked = [...rows, ...PICKED.map(box)];
  if (scene === 'rows') return picked;
  const review = [...picked, box('Wrap-up'), button('Preview copy')];
  if (scene === 'busy') return [...review, button('Copy rows')];
  if (scene === 'part') return [...review, box('Replace Duration'), button('Copy rows')];
  return review;
}

/** Makes each press once its control is on screen, then marks the page as ready. */
function useScene(scene: CopyScene) {
  useEffect(() => {
    const steps = presses(scene);
    const root = document.documentElement;
    const timer = window.setInterval(() => {
      const next = steps[0];
      if (!next) {
        window.clearInterval(timer);
        root.setAttribute('data-copy-from-ready', scene);
        return;
      }
      const el = next();
      if (!el || (el as HTMLButtonElement).disabled) return;
      steps.shift();
      el.click();
    }, 60);
    return () => {
      window.clearInterval(timer);
      root.removeAttribute('data-copy-from-ready');
    };
  }, [scene]);
}

const save: FieldSaveTransport = async (request) => ({ status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: { recorded: false, reason: 'unconfigured' } });

export function CopyFromScreen({ scene }: { scene: CopyScene }) {
  const server = useMemo(() => sceneServer(scene), [scene]);
  const [plan, setPlan] = useState(server.plan);
  const canEdit = plan.canEdit;
  const offline = scene === 'menu-offline';
  const running = scene === 'review-live';
  // The server holds the plan: a reload after a write reads it again, as the real route does.
  const actions = useMemo(() => (canEdit ? { ...fixtureActions(plan), refresh: () => setPlan(server.plan()) } : undefined), [canEdit, plan, server]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', offline });
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const live = useLiveService({
    serviceId: plan.channelId,
    canEdit,
    schedule: MANILA,
    window: span,
    clock: { dateKey: '2026-12-13', minutes: running ? 9 * 60 + 47 : 7 * 60 + 15 },
    frozenClock: true,
    initialEditing: running,
  });
  const [seen, setSeen] = useState(false);
  const history = useMemo<MenuItem[]>(() => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => undefined }], []);
  useScene(scene);

  return (
    <AppShell user={canEdit ? PEOPLE.planner : PEOPLE.viewer} rosterCount={canEdit ? 1 : 3} current="services">
      <ServiceActionsHost
        plan={plan}
        api={server.api}
        time="9:00 AM"
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        offline={offline}
        live={live.phase === 'running'}
        unsaved={scene === 'menu-unsaved'}
        navigate={() => undefined}
        extraItems={canEdit ? history : undefined}
        readFirst={live.readFirst}
      >
        {(parts) => (
          <ServiceWorkspace
            plan={plan}
            title="Sunday Service"
            time="9:00 AM"
            date="Sun 13 Dec"
            sub="Manila · Main Auditorium"
            savedAt="9:46 AM"
            songs={FIXTURE_SONGS}
            actions={actions}
            offline={offline}
            roleOptions={ROLE_OPTIONS}
            onChangeRole={() => undefined}
            {...editing}
            live={live}
            presence={canEdit ? <PresenceAvatars people={PRESENCE} /> : undefined}
            editing={canEdit ? { [ACT.sermon]: 'Paolo Reyes' } : undefined}
            changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
            headerTools={parts.headerTools}
            moreItems={parts.moreItems}
            copied={parts.copied}
            copyUndo={canEdit ? server.client : undefined}
          />
        )}
      </ServiceActionsHost>
    </AppShell>
  );
}
