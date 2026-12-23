'use client';

import { useEffect, useMemo, useState } from 'react';
import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { initialsFromName } from '@/lib/v3/roster/viewer/viewerRules';
import '@/v3/actions/actions.css';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { assignment, FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond } from '@/v3/roster/fixtureData';
import '@/v3/roster/roster.css';
import { RosterScreen } from '@/v3/roster/RosterScreen';
import { fixtureGrid, fixtureScope, LEADER_TODAY, LEADER_USER, personIdOf, PRODUCTION } from '@/v3/roster/leader/fixtureData';
import '@/v3/roster/leader/leader.css';
import '@/v3/roster/leader/edit/edit.css';
import { placeOf } from '@/v3/roster/leader/edit/editModel';
import type { LeaderEditServices } from '@/v3/roster/leader/edit/editTypes';
import { createFixtureStore } from '@/v3/roster/leader/edit/fixtureServices';
import { useLeaderEditing } from '@/v3/roster/leader/LeaderWorkspace';
import { TeamPhotosContext } from '@/v3/roster/leader/photos';
import { createSaveQueue } from '@/v3/roster/leader/saves/saveQueue';
import type { LeaderEditTarget, LeaderInitial } from '@/v3/roster/leader/types';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import '@/v3/ui/campus-menu/campus-menu.css';
import { FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { applyTypedName, KeyRoleSourceContext, matchesName, splitNames, type KeyRoleSource } from '@/v3/workspace/rolePicker/source';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import '@/v3/workspace/workspace.css';
import { faceOf, fixtureTeamPhotos, hasPhoto, withGridPhotos, withPickerPhotos } from './sample';

const DAY = '2026-12-20';

/** The sample Production team, read with initials and photo flags. Writes never answer, so an add stays saving. */
function photoServices(): LeaderEditServices {
  const { services } = createFixtureStore();
  const never = () => new Promise<never>(() => undefined);
  return {
    grid: async (input) => {
      const read = await services.grid(input);
      return read.ok ? { ...read, data: withGridPhotos(read.data) } : read;
    },
    people: async (input) => {
      const read = await services.people(input);
      return read.ok ? { ...read, data: withPickerPhotos(read.data) } : read;
    },
    assign: never,
    remove: never,
    move: never,
    resend: never,
    markAccepted: never,
  };
}

/** Camera 1 on 20 December at 9:00: Jun and Carlo are on it. */
function sharedCell() {
  const grid = withGridPhotos(fixtureGrid(PRODUCTION));
  const occurrence = grid.occurrences.find((o) => o.date === DAY && o.startTime === '09:00')!;
  const position = grid.positions.find((p) => p.name === 'Camera 1')!;
  const occupants = occurrence.cells.find((c) => c.locationId === position.locationId)!.occupants;
  return { occurrence, position, occupants };
}

interface LeaderScene {
  view: 'team' | 'member';
  personId?: number;
  /** Open the picker on Camera 1, searched. */
  search?: string;
  /** One add still on its way to Rock. */
  saving?: boolean;
}

function Leader({ view, personId, search, saving }: LeaderScene) {
  const [services] = useState(photoServices);
  const [saves] = useState(() => createSaveQueue({ holdMs: Infinity }));
  const [open] = useState<{ target: LeaderEditTarget; query?: string } | undefined>(() =>
    search === undefined ? undefined : { target: { kind: 'cell', team: PRODUCTION, ...sharedCell() }, query: search },
  );
  useEffect(() => {
    if (!saving) return;
    const grid = fixtureGrid(PRODUCTION);
    const occurrence = grid.occurrences.find((o) => o.date === DAY && o.startTime === '09:00')!;
    const position = grid.positions.find((p) => p.name === 'Camera 2')!;
    const change = {
      action: 'assign' as const,
      person: { personId: personIdOf(0), name: 'Bea Villanueva', initials: 'BV', hasPhoto: true, photoPlace: 'picker' as const },
      to: placeOf(position, occurrence),
      others: 0,
    };
    // The queue ignores a change it already holds, so running twice adds nothing.
    saves.add({ team: PRODUCTION, change, services, hold: false });
  }, [saving, saves, services]);
  const editing = useLeaderEditing({ services, initial: open, saves });
  const stable = useMemo(
    () => ({
      initial: { view, edit: true, personId } satisfies LeaderInitial,
      data: {
        state: 'ready' as const,
        assignments: [assignment({ attendanceId: 202, date: DAY, service: 'Sunday Service', startTime: '09:00', role: 'Service Producer', team: 'Production', status: 'confirmed' })],
      },
      scope: { ok: true, data: fixtureScope([PRODUCTION]) } as const,
      loaders: { grid: services.grid, people: services.people },
    }),
    [view, personId, services],
  );
  return (
    <TeamPhotosContext.Provider value={fixtureTeamPhotos}>
      <AppShell user={LEADER_USER} rosterCount={1} current="roster">
        <RosterScreen
          today={FIXTURE_TODAY}
          data={stable.data}
          respond={fixtureRespond}
          loadedAt={FIXTURE_LOADED_AT}
          online
          leader={{ scope: stable.scope, loaders: stable.loaders, onEdit: editing.onEdit, homeCampus: 'MNL', today: LEADER_TODAY, initial: stable.initial, saves }}
        />
        {editing.sheet}
      </AppShell>
    </TeamPhotosContext.Provider>
  );
}

/** The Team grid: photos, initials, a photo that fails and one add still saving. */
export function PhotosGrid() {
  return <Leader view="team" saving />;
}

/** The picker: who is already there, team members, and a guest found by search with initials. */
export function PhotosPicker() {
  return <Leader view="team" search="la" />;
}

/** Member schedule: the chosen person with their picture. */
export function PhotosMember() {
  return <Leader view="member" personId={personIdOf(0)} />;
}

// ---- Key roles ----

const SCHEDULE = { dateKey: DAY, timeZone: 'Asia/Manila', campusName: 'Manila' };
const CLOCK = { dateKey: '2026-12-13', minutes: 9 * 60 + 47 };

const save: FieldSaveTransport = async (request) => ({
  status: 'saved',
  itemId: request.itemId,
  field: request.field,
  value: request.value,
  history: { recorded: false, reason: 'unconfigured' },
});

function withRolePeople(roles: readonly PlanKeyRole[]) {
  const names = [...new Set([...Object.values(ROLE_OPTIONS).flat(), ...roles.flatMap((r) => splitNames(r.value))])];
  const person = (name: string): KeyRolePerson => ({ personId: names.indexOf(name) + 1, name, initials: initialsFromName(name), hasPhoto: hasPhoto(name) });
  const planRoles = roles.map((role): PlanKeyRole => {
    // One role typed on the runsheet: initials from the name, never a picture.
    if (role.role === 'Host Core Cap') return { role: role.role, state: 'not-linked', value: 'Dan Whitaker' };
    // Two people on one role, each with their own picture.
    const value = role.role === 'Worship Leaders' ? 'Mara Santos, Paolo Reyes' : role.value;
    const people = splitNames(value).map(person);
    return { ...role, value, ...(people.length ? { people } : {}) };
  });
  const on = new Map(planRoles.map((r) => [r.role, splitNames(r.value)]));
  const source: KeyRoleSource = {
    readTeam: async (role) => ({ status: 'ok', roleTitle: role, onRole: (on.get(role) ?? []).map(person), members: (ROLE_OPTIONS[role] ?? []).map(person) }),
    change: async (role, op, { name }) => {
      on.set(role, applyTypedName(on.get(role) ?? [], op, name));
      return { status: 'saved', people: on.get(role)!.map(person) };
    },
    searchPeople: async (query) => names.filter((name) => matchesName(name, query)),
    saveTyped: async (role, op, name) => {
      on.set(role, applyTypedName(on.get(role) ?? [], op, name));
      return { status: 'saved', names: on.get(role)! };
    },
    photoSrc: (personId) => faceOf(names[personId - 1] ?? ''),
  };
  return { planRoles, source };
}

function KeyRolesWorkspace() {
  const plan = useMemo(() => fixturePlan({ canEdit: true, startMinutes: 8 * 60, channelId: 2300, entitled: false }), []);
  const { planRoles, source } = useMemo(() => withRolePeople(plan.keyRoles), [plan]);
  const [roles, setRoles] = useState(planRoles);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const api = useMemo(() => fixtureServiceApi(), []);
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM' });
  const live = useLiveService({ serviceId: 2300, canEdit: true, schedule: SCHEDULE, window: span, clock: CLOCK, frozenClock: true, initialEditing: true });
  return (
    <KeyRoleSourceContext.Provider value={source}>
      <ServiceActionsHost plan={plan} api={api} time="9:00 AM" savedAt="9:46 AM" now={FIXTURE_NOW} origin="https://runsheet.favor.church" navigate={() => undefined} readFirst={live.readFirst}>
        {(parts) => (
          <ServiceWorkspace
            plan={{ ...plan, keyRoles: roles }}
            title="Sunday Service"
            time="9:00 AM"
            date="Sun 20 Dec"
            sub="Manila · Main Auditorium"
            savedAt="9:46 AM"
            songs={FIXTURE_SONGS}
            actions={actions}
            offline={false}
            onChangeRole={(name, value, people) => setRoles((was) => was.map((r) => (r.role === name ? { ...r, value, people } : r)))}
            {...editing}
            live={live}
            headerTools={parts.headerTools}
            moreItems={parts.moreItems}
            initial={{ disclosures: ['roles'] }}
          />
        )}
      </ServiceActionsHost>
    </KeyRoleSourceContext.Provider>
  );
}

/** Key roles in the Timeline, the disclosure, the strip (Bulk edit) and the role picker. */
export function PhotosKeyRoles() {
  return (
    <AppShell user={LEADER_USER} rosterCount={1} current="services">
      <KeyRolesWorkspace />
    </AppShell>
  );
}
