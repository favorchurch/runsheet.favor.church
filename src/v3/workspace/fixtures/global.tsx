'use client';

import { ArrowDownTrayIcon, ShareIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import type { PlanActivity, PlanKeyRole, SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { useCompareSet, type UseCompareSetOptions } from '@/v3/actions/useCompareSet';
import type { ServiceOption } from '@/v3/actions/types';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { MenuItem } from '@/v3/ui';
import '../workspace.css';
import { globalViewerTime } from '../globalTime';
import { titleStartMinutes, workspaceHeading } from '../heading';
import { fixturePrepClient } from '@/v3/prep/fixtures/client';
import { prepEvent, withStart } from '@/v3/prep/model';
import type { PrepHost, PrepSheetStart } from '@/v3/prep/types';
import { retime } from '../model';
import { ServiceWorkspace } from '../ServiceWorkspace';
import { WorkspaceNoAccess } from '../states';
import { ROLE_OPTIONS, SERVICE_ROSTER_URL, fixtureActions, fixturePlan } from './data';

/**
 * Issue 286 renders: the rundown of a Global runsheet ("Global Prayer Night", Wed 20 Jan 2027, 6PM
 * Manila) as an editor, a view-only Global Staff member in Manila and a Brisbane volunteer, and the
 * No access screen for a copied link. The heading, the Manila strip and the shifted times come
 * from the same code the route uses; only the plan and the person are fixture data.
 */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const NINA = { name: 'Nina Cruz', initials: 'NC', campus: 'Manila', email: 'nina.cruz@example.org' };
const BEN = { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' };
const JUN = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };

const DAN = { name: 'Dan Whitaker', initials: 'DW', campus: 'Brisbane', email: 'dan.whitaker@example.org' };

type Who = 'editor' | 'staff' | 'volunteer' | 'brisbaneEditor';
const PEOPLE: Record<Who, { user: typeof MARA; rosterCount: number; viewer: RunsheetCampusCode; canEdit: boolean }> = {
  editor: { user: MARA, rosterCount: 1, viewer: 'MNL', canEdit: true },
  staff: { user: NINA, rosterCount: 1, viewer: 'MNL', canEdit: false },
  volunteer: { user: BEN, rosterCount: 1, viewer: 'BNE', canEdit: false },
  brisbaneEditor: { user: DAN, rosterCount: 0, viewer: 'BNE', canEdit: true },
};

/** The sample runsheet's name: Manila 6PM. The first activity starts half an hour before. */
const NAME = 'Global Prayer Night // January 20, 2027 // 6PM';
const START = 17 * 60 + 30;

const ROWS: Array<{ title: string; dur: number; people: string[]; detail?: string }> = [
  { title: 'Tech Check', dur: 20, people: ['Carlo Mendoza'], detail: 'Audio, slides and the stream link with every campus.' },
  { title: 'Team Huddle', dur: 10, people: ['Mara Santos'], detail: 'Pray together and confirm the flow.' },
  { title: 'Welcome', dur: 3, people: ['Liza Ramos'], detail: 'Welcome every campus. Introduce the three prayer points.' },
  { title: 'Worship', dur: 7, people: ['Ana Lopez'], detail: 'One song, stripped back.' },
  { title: 'Prayer Points', dur: 15, people: ['Ptr. Noel Aquino'], detail: 'Our church, our cities, the year ahead. Five minutes each.' },
  { title: 'Closing Prayer and Blessing', dur: 5, people: ['Ptr. Noel Aquino'] },
];

const ROLES: PlanKeyRole[] = [
  ['Service Director', 'Paolo Reyes'],
  ['Service Producer', 'Mara Santos'],
  ['Assistant Service Producers', ''],
  ['Worship Leaders', 'Ana Lopez'],
].map(([role, value]) => ({ role, value, state: 'linked' as const, rosterUrl: SERVICE_ROSTER_URL }));

/** Issue 422: the same roles, none linked to Rock. */
const UNLINKED_ROLES: PlanKeyRole[] = ROLES.map(({ role, value }) => ({ role, value, state: 'not-linked' as const }));

function activities(empty: boolean): PlanActivity[] {
  if (empty) return [];
  return retime(
    ROWS.map((row, index) => ({
      id: index + 1,
      order: index,
      title: row.title,
      titleText: row.title,
      durationMinutes: row.dur,
      plannedStartMinutes: 0,
      plannedEndMinutes: 0,
      songItemId: null,
      detail: row.detail ?? '',
      people: [{ key: 'PLATFORM', label: 'Anchor / Preacher', names: row.people }],
      teamNotes: [],
      fields: {},
    })),
    START,
  );
}

function globalPlan(canEdit: boolean, empty: boolean, keyRoles: PlanKeyRole[], entitled = true): ServicePlan {
  const base = fixturePlan({ canEdit, entitled, empty, channelId: 2400 });
  const rows = activities(empty);
  return {
    ...base,
    name: NAME,
    subtitle: '',
    serviceStartMinutes: START,
    plannedEndMinutes: rows.length ? rows[rows.length - 1].plannedEndMinutes : START,
    activities: rows,
    keyRoles,
    rosterUrl: SERVICE_ROSTER_URL,
  };
}

const icon = (Icon: typeof ShareIcon) => <Icon aria-hidden="true" className="v3-ic" />;
const MORE: MenuItem[] = [
  { id: 'share', label: 'Share', icon: icon(ShareIcon) },
  { id: 'pdf', label: 'Export PDF', icon: icon(ArrowDownTrayIcon) },
];

const save = async (request: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => ({
  status: 'saved',
  itemId: request.itemId,
  field: request.field,
  value: request.value,
  history: { recorded: false, reason: 'unconfigured' },
});

/** Issue 601: what is there to compare with. The plans are made up from the action fixtures. */
const COMPARE_SERVICES: ServiceOption[] = [
  { channelId: 2401, name: 'MNL Midweek Service // January 20, 2027 // 7PM', time: '7PM' },
  { channelId: 2402, name: 'BNE Midweek Service // January 20, 2027 // 6PM', time: '6PM' },
  { channelId: 2403, name: 'Global Leaders Night // January 27, 2027 // 6PM', time: '6PM' },
  { channelId: 2404, name: 'Global Conference // March 5, 2027 // 9AM', time: '9AM' },
  { channelId: 2405, name: 'MNL Sunday Service // January 24, 2027 // 9AM', time: '9AM' },
];
const COMPARE_NOW = new Date('2027-01-20T09:00:00+08:00');
const COMPARE_API: UseCompareSetOptions['api'] = {
  listServices: async () => ({ success: true, services: COMPARE_SERVICES }),
  loadPlan: async (channelId) => {
    const service = COMPARE_SERVICES.find((option) => option.channelId === channelId)!;
    return { success: true, plan: { ...globalPlan(false, false, ROLES), channelId, name: service.name, activities: activities(false).filter((row) => row.title !== 'Team Huddle') } };
  },
  loadSong: async () => ({ success: false, song: null }),
};

/** Issue 543: `prep` shows the prep start line; its `sheet` is open from the start. `views` adds Cards and Table, for a campus viewer, who is sent no preacher notes. */
export function GlobalRundown({ who, empty = false, unlinked = false, views = false, compared = false, prep }: { who: Who; empty?: boolean; unlinked?: boolean; views?: boolean; compared?: boolean; prep?: { sheet?: PrepSheetStart } }) {
  const { user, rosterCount, viewer, canEdit } = PEOPLE[who];
  const [start, setStart] = useState(START);
  const plan = useMemo(() => withStart(globalPlan(canEdit, empty, unlinked ? UNLINKED_ROLES : ROLES, prep || views ? canEdit : true), start), [canEdit, empty, unlinked, views, prep, start]);
  const [roles, setRoles] = useState(plan.keyRoles);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const editing = useActivityEditing({ plan, save, savedAt: '9:46 AM' });
  const compare = useCompareSet({ plan, api: COMPARE_API, now: COMPARE_NOW, offline: false });
  const schedule = serviceSchedule(plan.name);
  const globalTime = globalViewerTime(schedule.dateKey ?? '', titleStartMinutes(plan.name) ?? START, viewer);
  const heading = workspaceHeading(plan.name, plan.subtitle, schedule, globalTime);
  const host = useMemo<PrepHost | undefined>(() => {
    if (!prep) return undefined;
    const event = prepEvent(NAME, serviceSchedule(NAME));
    return { ...event, client: fixturePrepClient({ start: START, event: event.event, delayMs: 300 }), onStart: setStart, initial: prep.sheet };
    // The made-up Rock lasts as long as the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <AppShell user={user} rosterCount={empty ? 0 : rosterCount} current="services">
      <ServiceWorkspace
        plan={{ ...plan, keyRoles: roles }}
        {...heading}
        globalTime={globalTime}
        savedAt="9:46 AM"
        songs={{}}
        actions={actions}
        moreItems={MORE}
        roleOptions={ROLE_OPTIONS}
        // The stamped editor renders show the key-role pickers; a view-only person gets plain names.
        onChangeRole={canEdit ? (role, value) => setRoles((prev) => prev.map((r) => (r.role === role ? { ...r, value } : r))) : undefined}
        // An editor's rundown here is the plain timeline (no edit bar), as the stamped renders show it.
        {...(canEdit && !prep ? {} : editing)}
        prep={host}
        compare={compared ? compare : undefined}
        {...(views ? { renderBulk: () => null, onLayoutChange: () => undefined } : {})}
      />
    </AppShell>
  );
}

/** M08, D05: an editor in Manila, six activities. */
export const G286Editor = () => <GlobalRundown who="editor" />;
/** M07, D09: the editor's rundown just after Create, no activities yet. */
export const G286EditorEmpty = () => <GlobalRundown who="editor" empty />;
/** M12: Global Staff in Manila, view only. */
export const G286Staff = () => <GlobalRundown who="staff" />;
/** M14, D06, T02: a volunteer in Brisbane, view only, with the Manila strip. */
export const G286Volunteer = () => <GlobalRundown who="volunteer" />;
/** Issue 543 C: the runsheet as a campus viewer opens it, in Manila and in Brisbane, and as its editor does. */
export const F543SheetViewer = () => <GlobalRundown who="staff" views />;
export const F543SheetBrisbane = () => <GlobalRundown who="volunteer" views />;
export const F543SheetEditor = () => <GlobalRundown who="editor" />;
/** Issue 601: a Global runsheet with something to compare with, from the More menu. */
export const S601GlobalCompare = () => <GlobalRundown who="staff" views compared />;
/** Issue 422: the Global Timeline with unlinked key roles, as a Brisbane volunteer reads it. */
export const R422GlobalTimeline = () => <GlobalRundown who="volunteer" unlinked />;
/** M15, D07: the shipped No access screen for a copied Global link. */
export function G286Denied() {
  return (
    <AppShell user={JUN} rosterCount={3} current="services">
      <WorkspaceNoAccess />
    </AppShell>
  );
}
