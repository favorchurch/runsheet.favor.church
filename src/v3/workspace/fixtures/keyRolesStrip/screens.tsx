'use client';

import { useMemo, useState } from 'react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3PresenceEntry } from '@/lib/v3/store/types';
import '@/v3/actions/actions.css';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { PresenceAvatars } from '@/v3/awareness/PresenceAvatars';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { ServiceWorkspace } from '../../ServiceWorkspace';
import '../../workspace.css';
import { FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixturePlan } from '../data';

/**
 * Issue 301 Key roles strip renders: the table in Bulk edit and for a view-only person, with the
 * people and dates of the stamped captures. Fixture data only.
 */
const save: FieldSaveTransport = async (request): Promise<SaveFieldResult> => ({
  status: 'saved',
  itemId: request.itemId,
  field: request.field,
  value: request.value,
  history: { recorded: false, reason: 'unconfigured' },
});

const PERSON = (personId: number, displayName: string): V3PresenceEntry => ({
  channelId: 2300,
  personId,
  displayName,
  mode: 'viewing',
  editingItemId: null,
  lastHeartbeatAt: '2026-12-13T01:46:00.000Z',
  expiresAt: '2026-12-13T02:46:00.000Z',
});

interface Scene {
  user: { name: string; initials: string; campus: string; email: string };
  rosterCount: number;
  open: boolean;
  canEdit?: boolean;
  /** The service's date; the clock reads 9:46 AM on 13 December, so that date is running. */
  day: 13 | 20;
  time: string;
  startMinutes: number;
  place: string;
  campus: 'Manila' | 'Brisbane';
  linked?: boolean;
  others?: V3PresenceEntry[];
  clock?: typeof CLOCK;
  /** The runsheet's channel name (runsheet#455 renders). */
  name?: string;
}

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const CLOCK = { dateKey: '2026-12-13', minutes: 9 * 60 + 46 };
/** The stamped Brisbane capture reads a minute later. */
const BRISBANE_CLOCK = { ...CLOCK, minutes: CLOCK.minutes + 1 };

/** The stamped Sunday: 20 December, 9:00 AM Manila, seen by its planner. */
export const SUNDAY: Scene = {
  user: MARA,
  rosterCount: 1,
  open: true,
  day: 20,
  time: '9:00 AM',
  startMinutes: 8 * 60,
  place: 'Main Auditorium',
  campus: 'Manila',
};

function Workspace({ open, canEdit = true, day, time, startMinutes, place, campus, linked = true, others, clock = CLOCK, name }: Scene) {
  const plan = useMemo(
    () => fixturePlan({ canEdit, roles: linked ? 'linked' : 'not-linked', startMinutes, channelId: 2300, entitled: false, name }),
    [canEdit, linked, startMinutes, name],
  );
  const [roles, setRoles] = useState(plan.keyRoles);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const api = useMemo(() => fixtureServiceApi(), []);
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', initial: { layout: 'bulk' } });
  const schedule = useMemo(
    () => ({ dateKey: `2026-12-${day}`, timeZone: campus === 'Manila' ? 'Asia/Manila' : 'Australia/Brisbane', campusName: campus }),
    [day, campus],
  );
  const live = useLiveService({ serviceId: 2300, canEdit, schedule, window: span, clock, frozenClock: true, initialEditing: canEdit });

  return (
    <ServiceActionsHost
      plan={plan}
      api={api}
      time={time}
      savedAt="9:46 AM"
      now={FIXTURE_NOW}
      origin="https://runsheet.favor.church"
      navigate={() => undefined}
      readFirst={live.readFirst}
    >
      {(parts) => (
        <ServiceWorkspace
          plan={{ ...plan, keyRoles: roles }}
          title="Sunday Service"
          time={time}
          date={`Sun ${day} Dec`}
          sub={`${campus} · ${place}`}
          savedAt="9:46 AM"
          songs={FIXTURE_SONGS}
          actions={canEdit ? actions : undefined}
          offline={false}
          onChangeRole={(name, value) => setRoles((was) => was.map((r) => (r.role === name ? { ...r, value } : r)))}
          roleOptions={ROLE_OPTIONS}
          {...editing}
          live={live}
          presence={others ? <PresenceAvatars people={others} /> : undefined}
          headerTools={parts.headerTools}
          moreItems={parts.moreItems}
          initial={{ disclosures: open ? ['roles'] : [] }}
        />
      )}
    </ServiceActionsHost>
  );
}

export function Screen(scene: Scene) {
  return (
    <AppShell user={scene.user} rosterCount={scene.rosterCount} current="services">
      <Workspace {...scene} />
    </AppShell>
  );
}

/** 301-table-key-roles-closed-default */
export function TableStripClosed() {
  return <Screen {...SUNDAY} open={false} />;
}

/** runsheet#455: the closed table on a dated Manila runsheet, for the link to RSVP. */
export function RsvpTable() {
  return <Screen {...SUNDAY} open={false} name="MNL Crowne // December 20, 2026 // 9AM" />;
}

/** 301-table-key-roles-open */
export function TableStripOpen() {
  return <Screen {...SUNDAY} />;
}

/** 301-view-only-person-table */
export function ViewOnlyTable() {
  return (
    <Screen
      {...SUNDAY}
      user={{ name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' }}
      rosterCount={3}
      canEdit={false}
    />
  );
}

/** 301-campus-not-linked-to-rock-brisbane */
export function BrisbaneTable() {
  return (
    <Screen
      {...SUNDAY}
      user={{ name: 'Dan Whitaker', initials: 'DW', campus: 'Brisbane', email: 'dan.whitaker@example.org' }}
      rosterCount={0}
      day={13}
      time="9:30 AM"
      startMinutes={8 * 60 + 30}
      place="Kelvin Grove Hall"
      campus="Brisbane"
      linked={false}
      clock={BRISBANE_CLOCK}
    />
  );
}

/** 301-live-service-table */
export function LiveTable() {
  return <Screen {...SUNDAY} day={13} others={[PERSON(11, 'Paolo Reyes'), PERSON(12, 'Hannah Lim')]} />;
}
