'use client';

import { ChevronDownIcon, ClockIcon, SignalIcon } from '@heroicons/react/24/outline';
import { useContext, useEffect, useMemo, useState } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import type { PlanActivity, SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import '@/v3/actions/actions.css';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { PresenceAvatars } from '@/v3/awareness/PresenceAvatars';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import '@/v3/songs/key/key.css';
import { EditingFixtureContext, useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { EditorServices } from '@/v3/editor/types';
import { VersionHistory } from '@/v3/history/VersionHistory';
import { HISTORY_NOW, HISTORY_TIME_ZONE, fixtureHistoryClient } from '@/v3/history/fixtures/data';
import { NoServiceToday } from '@/v3/runsheet-tab/states';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { useShell } from '@/v3/shell/ShellContext';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import '@/v3/sync/sync.css';
import type { MenuItem } from '@/v3/ui';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import { sceneActivities, type SectionScene } from '@/v3/sections/fixtures/rows';
import type { SectionSheetAsk } from '@/v3/sections/sheet/useSectionChanges';
import { parseTimeToMinutes } from '@/lib/runsheetTime';
import { fixturePrepClient, type FixturePrep } from '@/v3/prep/fixtures/client';
import { withStart } from '@/v3/prep/model';
import type { PrepHost, PrepSheetStart } from '@/v3/prep/types';
import { retime, type TeamViewId } from '@/v3/workspace/model';
import { moveTo, timeChanges } from '@/v3/workspace/reorder';
import type { MoveRecord } from '@/v3/workspace/useReorder';
import { ServiceWorkspace, type TodayChoice } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceSong } from '@/v3/workspace/types';
import type { AwarenessClient } from '@/v3/awareness/types';
import { OtherEditorMount } from '@/v3/workspace/otherEditor/OtherEditorMount';
import { WorkspaceSkeleton } from '@/v3/workspace/states';
import '@/v3/workspace/workspace.css';
import { serviceWindow, type ServiceSchedule } from '../lifecycle';
import { useLiveService } from '../useLiveService';

/**
 * Revision 6 renders (SPEC 13.10, renders/R6-*) for /dev/v3/[render]: one workspace per service,
 * read-first while live. Fixture data only: the clock is fixed on Sunday 13 December 2026 (7:15 AM
 * before, 9:47 AM during, 11:20 AM after, Manila time) and nothing leaves the browser.
 */

/** A heading has no songs of its own, so the section scenes show none. */
const NO_SONGS = {};
/** The S251 song picker searches the made-up songs above, by title. */
const MADE_UP_SERVICES = {
  searchSongs: async (query: string) => {
    const all = Object.values(MADE_UP_SONGS).flat();
    const q = query.trim().toLowerCase();
    return q ? all.filter((song) => song.title.toLowerCase().includes(q)) : all;
  },
} as EditorServices;
/** The S251 routes show made-up songs only, so the song-key pictures carry no real titles. */
const MADE_UP_SONGS: typeof FIXTURE_SONGS = {
  [ACT.fastSongs]: [
    { id: 'm1', title: 'Paper Lantern Road', key: 'G', bpm: 120 },
    { id: 'm2', title: 'Tin Harbour Light', key: 'A', bpm: 126 },
    { id: 'm3', title: 'Cedar Field Morning', key: 'B', bpm: 132 },
  ],
  [ACT.slowSongs]: [
    { id: 'm4', title: 'Glass River Hymn Through The Long Quiet Evening Service', key: 'G', bpm: 68 },
    { id: 'm5', title: 'Lantern Tide', key: 'E', bpm: 72 },
    { id: 'm6', title: 'Quiet Orchard Hymn', key: 'C', bpm: 64 },
  ],
};
/** The names the three same-day services need for the workspace bar to offer its compare toggles. */
const SAME_DAY: Partial<Record<number, string>> = { 2291: '9AM', 2292: '11AM', 2293: '4PM' };
const TODAY = '2026-12-13';
const CLOCKS = {
  before: { dateKey: TODAY, minutes: 7 * 60 + 15 },
  during: { dateKey: TODAY, minutes: 9 * 60 + 47 },
  beforeEnd: { dateKey: TODAY, minutes: 10 * 60 + 45 },
  end: { dateKey: TODAY, minutes: 10 * 60 + 46 },
  after: { dateKey: TODAY, minutes: 11 * 60 + 20 },
} satisfies Record<string, CampusClock>;
type ClockId = keyof typeof CLOCKS;

/** No change awareness for the other service's editor: there is no store. */
const NO_STORE = { success: true, available: false } as const;
const NO_AWARENESS: AwarenessClient = {
  getAwareness: async () => NO_STORE,
  getChanges: async () => ({ ...NO_STORE, entries: [] }),
  heartbeat: async () => NO_STORE,
  markSeen: async () => NO_STORE,
  leave: async () => NO_STORE,
};

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
const DAN = { name: 'Dan Whitaker', initials: 'DW', campus: 'Brisbane', email: 'dan.whitaker@example.org' };

const MANILA: ServiceSchedule = { dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' };

interface FixtureService {
  id: number;
  title: string;
  time?: string;
  date?: string;
  sub: string;
  schedule: ServiceSchedule;
  /** First activity, minutes past midnight. */
  start: number;
  /** The live Sunday 9:00 AM service carries the change awareness and presence fixtures. */
  busy?: boolean;
  roles?: 'linked' | 'not-linked';
  /** Created from a template a moment ago: titles and lengths only. */
  bare?: boolean;
}

const SERVICES = {
  sun9: { id: 2291, title: 'Sunday Service', time: '9:00 AM', date: 'Sun 13 Dec', sub: 'Manila · Main Auditorium', schedule: MANILA, start: 8 * 60, busy: true },
  sun11: { id: 2292, title: 'Sunday Service', time: '11:00 AM', date: 'Sun 13 Dec', sub: 'Manila · Main Auditorium', schedule: MANILA, start: 10 * 60 },
  sun16: { id: 2293, title: 'Sunday Service', time: '4:00 PM', date: 'Sun 13 Dec', sub: 'Manila · Main Auditorium', schedule: MANILA, start: 15 * 60 },
  sun9b: {
    id: 2300,
    title: 'Sunday Service',
    time: '9:00 AM',
    date: 'Sun 20 Dec',
    sub: 'Manila · Main Auditorium',
    schedule: { ...MANILA, dateKey: '2026-12-20' },
    start: 8 * 60,
  },
  sun27: {
    id: 2310,
    title: 'Sunday Service',
    time: '9:00 AM',
    date: 'Sun 27 Dec',
    sub: 'Manila · Main Auditorium',
    schedule: { ...MANILA, dateKey: '2026-12-27' },
    start: 8 * 60,
    bare: true,
  },
  old6: {
    id: 2280,
    title: 'Sunday Service',
    time: '9:00 AM',
    date: 'Sun 6 Dec',
    sub: 'Manila · Main Auditorium',
    schedule: { ...MANILA, dateKey: '2026-12-06' },
    start: 8 * 60,
  },
  // Issue 543: just after midnight, so prep is on the evening before.
  nye: {
    id: 2330,
    title: 'New Year Prayer',
    time: '12:30 AM',
    date: 'Fri 1 Jan',
    sub: 'Manila · Main Auditorium',
    schedule: { ...MANILA, dateKey: '2027-01-01', eventMinutes: 30 },
    start: 23 * 60 + 30,
  },
  t1: { id: 900, title: 'Sunday Service', sub: '', schedule: { ...MANILA, dateKey: null, template: true }, start: 8 * 60 },
  bne13: {
    id: 5000,
    title: 'Sunday Service',
    time: '9:30 AM',
    date: 'Sun 13 Dec',
    sub: 'Brisbane · Kelvin Grove Hall',
    schedule: { dateKey: TODAY, timeZone: 'Australia/Brisbane', campusName: 'Brisbane' },
    start: 8 * 60 + 30,
    roles: 'not-linked',
  },
} satisfies Record<string, FixtureService>;
type ServiceId = keyof typeof SERVICES;

function choice(service: FixtureService): TodayChoice {
  const plan = fixturePlan({ canEdit: false, startMinutes: service.start });
  return { id: service.id, title: service.title, time: service.time, window: serviceWindow(plan.activities, plan.serviceStartMinutes) };
}
const TODAY_MANILA: ServiceId[] = ['sun9', 'sun11', 'sun16'];

const PRESENCE = [
  { channelId: 2291, personId: 102, displayName: 'Paolo Reyes', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
  { channelId: 2291, personId: 103, displayName: 'Hannah Lim', mode: 'viewing' as const, editingItemId: null, lastHeartbeatAt: '', expiresAt: '' },
];

type SaveMode = 'ok' | 'conflict' | 'fail';
function fixtureSave(mode: SaveMode): FieldSaveTransport {
  return async (request): Promise<SaveFieldResult> =>
    mode === 'fail'
      ? { status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }
      : mode === 'conflict'
      ? { status: 'conflict', itemId: request.itemId, field: request.field, theirs: '<p>Changed by Paolo</p>', by: { personId: 102, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:40:00.000Z' } }
      : { status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: { recorded: false, reason: 'unconfigured' } };
}

const QUEUE = [
  { itemId: ACT.justAMinute, field: 'LIGHTING', value: '<p>House to 10%</p>' },
  { itemId: ACT.sermon, field: 'AUDIO', value: '<p>Headset 1, lectern mic muted</p>' },
  { itemId: ACT.mc2, field: 'AUDIO', value: '<p>Handheld 2, pad under, music low</p>' },
];

type Role = 'planner' | 'volunteer' | 'brisbane';

export interface R6Options {
  songKeys?: boolean;
  /** Changes the made-up plan before it is shown. Keep it stable: a new function makes a new plan. */
  reshape?: (plan: ServicePlan) => ServicePlan;
  /** Songs per activity instead of the fixture's. */
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  /** The 9:00 AM service without presence, the change bar and restricted notes. */
  quiet?: boolean;
  /** Enables interactive song key editing (SONGKEYS field + made-up 4PM sibling offer) for /dev/v3/S251-edit. */
  songKeysEdit?: boolean;
  role?: Role;
  entry?: 'tab' | 'link';
  service?: ServiceId;
  clock?: ClockId;
  /** Show an empty runsheet. */
  empty?: boolean;
  /** Start with editing turned on for this visit. */
  editing?: boolean;
  /** Turn editing on, then Finish editing, on open: the toast and read-first again. */
  finish?: boolean;
  expanded?: number[];
  editorOpen?: number;
  view?: TeamViewId;
  disclosures?: Array<'roles' | 'notes'>;
  hideEarlier?: boolean;
  /** Open the More menu or the title picker on open. */
  open?: 'more' | 'picker' | 'view';
  history?: boolean;
  offline?: boolean;
  /** Offer the same-day compare toggles of the service (runsheet 542). */
  compare?: boolean;
  /** Edits kept on this device (offline) or waiting for a decision (conflict). */
  queue?: number;
  conflict?: boolean;
  focusEdit?: boolean;
  /** Read from the top instead of the campus time line. */
  top?: boolean;
  // T4 (SPEC 14.4): the activity swipe renders (MG-01 to MG-06, MG-40, MG-47, MG-48).
  /** Start with this activity swiped open: start = Edit, end = Duplicate and Delete. */
  swiped?: { id: number; side: 'start' | 'end' };
  /** The delete confirmation for this activity is open. */
  confirmDelete?: number;
  /** Press this action of the swiped row on open: Delete (then confirm it) or Duplicate. */
  act?: 'delete' | 'duplicate';
  /** Scroll so this activity sits just under the header. */
  reveal?: number;
  // T22: bulk edit on every width (R6-G*, D04 to D07, D10, D12, T02, T03, T05).
  /** Open in Bulk edit. */
  bulk?: boolean;
  /** Steps played in the grid once it is open (focus a cell, type, scroll, tap a view-only cell). */
  grid?: GridSteps;
  /** Saves fail (R6-G13, D12). */
  saveFail?: boolean;
  // T5 (SPEC 14.5, 14.8): the reordering renders (MG-07 to MG-14, MG-18, MG-43, MG-46, MG-D1 to MG-D4).
  /** The row pressed in to 98.5%, as a hold looks at 140 ms (MG-07). */
  pressing?: number;
  /** Start in the reordering state: a row selected, moves already made (the rows are shown after them), a row held in the air. */
  reorder?: {
    selected?: number;
    /** Moves made: each activity goes from one position to another. The plan is shown after them, with the "Was" marks the last one leaves. */
    moves?: Array<{ id: number; from: number; to: number }>;
    /** A row held in the air over a slot, or released over the header to cancel. */
    carry?: { id: number; to: number; below?: number; over?: boolean };
  };
  /** The first-use tip line, shown at once (MG-18). */
  tip?: boolean;
  /** Runsheet 255: the rows with section headings as a scene has them ('before' is a runsheet without any). */
  sections?: SectionScene;
  /** Runsheet 255: sections can be made on a runsheet that has none yet ('before'). */
  sectionsOn?: boolean;
  /** Runsheet 255: the section sheet open at the start. Draw it only once Next's router has marked the entry. */
  sheet?: SectionSheetAsk;
  /** The Motion setting of the account sheet (MG-43 plays reduced). */
  motion?: 'reduced';
  /** Open this activity's More menu on open (MG-D1). */
  rowMenu?: number;
  /** Runsheet 542: whose draft the workspace keeps and how it is saved. */
  draft?: DraftHost;
  /** Issue 670: the day's tabs open these addresses. */
  tabs?: { href: (channelId: number) => string; navigate: (href: string) => void };
  /** Told of every write the scene asks for at once: a field save or a row action. */
  onWrite?: (what: string) => void;
  /** Issue 543: the prep start line, and its sheet as it opens. `personId`: the device keeps what is typed. */
  prep?: { start?: number; sheet?: PrepSheetStart; answer?: FixturePrep['answer']; personId?: number };
}

/** Grid steps a render starts from, as in the prototype's shot list. */
export interface GridSteps {
  /** Activity id and field key of the cell to focus. */
  focus?: { itemId: number; field: string };
  /** Text typed into the focused cell (a title, minutes or text cell). */
  type?: string;
  /** Scroll the grid to this position (sideways, down); Infinity scrolls to the end. */
  scroll?: [number, number];
  /** Tap the first Start cell (the view-only hint). */
  hint?: boolean;
  /** Press Add activity. */
  add?: boolean;
}

/** Plays the grid steps (R6-G*): what the prototype's shot list does by script. */
function useGridSteps(steps: GridSteps | undefined) {
  useEffect(() => {
    if (!steps) return;
    const timer = window.setTimeout(() => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      if (steps.scroll && wrap) wrap.scrollTo(Math.min(steps.scroll[0], wrap.scrollWidth), Math.min(steps.scroll[1], wrap.scrollHeight));
      if (steps.hint) document.querySelector<HTMLElement>('.v3-bk-ro')?.click();
      if (steps.add) document.querySelector<HTMLElement>('.v3-bk-foot .v3-btn')?.click();
      if (steps.focus) {
        const row = [...document.querySelectorAll('.v3-bk-grid tbody tr:not(.v3-bk-now)')].find((tr) =>
          tr.querySelector(`[aria-label="Activity title, row ${ACTIVITY_ORDER.indexOf(steps.focus!.itemId) + 1}"]`),
        );
        const columns = [...document.querySelectorAll('.v3-bk-grid thead th')].map((th) => th.getAttribute('data-key'));
        const cell = row?.children[columns.indexOf(steps.focus.field)];
        const target = cell?.querySelector<HTMLElement>('textarea, input, [role="textbox"]');
        target?.focus();
        if (steps.type !== undefined) window.setTimeout(() => typeInto(steps.type!), 50);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [steps]);
}

/** Types into the focused cell as a person would (React reads native input events). */
function typeInto(text: string) {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  document.execCommand('selectAll');
  document.execCommand('insertText', false, text);
}

/** Activity ids in plan order (the fixture plan). */
const ACTIVITY_ORDER = fixturePlan({ canEdit: true }).activities.map((a) => a.id);

/** Plays the steps a render starts from (open a menu, Edit then Finish editing, focus Edit). */
function useOpeningSteps({ open, finish, focusEdit, top, act, reveal, swiped, pressing, rowMenu, sections }: Pick<R6Options, 'open' | 'finish' | 'focusEdit' | 'top' | 'act' | 'reveal' | 'swiped' | 'pressing' | 'rowMenu' | 'sections'>) {
  const actOn = swiped?.id;
  useEffect(() => {
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
    let confirm: number | undefined;
    const timer = window.setTimeout(() => {
      if (top) window.scrollTo(0, 0);
      if (reveal !== undefined) {
        const row = document.querySelector<HTMLElement>(`[data-flip="a${reveal}"]`);
        const header = document.querySelector<HTMLElement>('.v3-ws-top')?.offsetHeight ?? 0;
        // The wide row's column names stick under the header too. Only the section scenes (runsheet 255) clear
        // them, so a heading stands in full; the other renders keep their scroll.
        const columns = sections ? (document.querySelector<HTMLElement>('.v3-ws-cols')?.offsetHeight ?? 0) : 0;
        if (row) window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY - header - columns);
      }
      if (act) {
        click(`[data-flip="a${actOn}"] [data-action="${act}"]`);
        if (act === 'delete') {
          confirm = window.setTimeout(() => {
            [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === 'Delete activity')?.click();
          }, 100);
        }
      }
      if (finish) {
        click('.v3-wsbar-edit');
        window.setTimeout(() => click('.v3-wsbar-done'), 50);
      }
      if (pressing !== undefined) {
        const row = document.querySelector<HTMLElement>(`[data-flip="a${pressing}"]`);
        if (row) row.style.scale = '0.985';
      }
      if (rowMenu !== undefined) click(`[data-flip="a${rowMenu}"] button[aria-label^="More actions for"]`);
      if (open === 'more') click('.v3-ws-top button[aria-label="More actions"]');
      if (open === 'picker') click('.v3-ws-pick');
      if (open === 'view') click('.v3-ws-fab .v3-fab-btn');
      if (focusEdit) document.querySelector<HTMLElement>('.v3-wsbar-edit')?.focus();
    }, 100);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(confirm);
    };
  }, [open, finish, focusEdit, top, act, reveal, actOn, pressing, rowMenu, sections]);
}

function Workspace({ options, serviceId, picked, onPick }: { options: R6Options; serviceId: ServiceId; picked: boolean; onPick?: (id: number) => void }) {
  const role = options.role ?? 'planner';
  const service = useMemo<FixtureService>(() => (options.quiet ? { ...SERVICES[serviceId], busy: false } : SERVICES[serviceId]), [serviceId, options.quiet]);
  const canEdit = role !== 'volunteer';
  const clock = CLOCKS[options.clock ?? 'during'];
  const shell = useShell();

  const planned = useMemo(() => {
    const base = fixturePlan({ canEdit, startMinutes: service.start, channelId: service.id, roles: service.roles, entitled: canEdit && Boolean(service.busy) });
    if (options.songKeys) {
      return {
        ...base,
        ...(options.songKeysEdit ? { songKeysEnabled: true as const } : {}),
        activities: base.activities.map((a) => {
          if (a.id === ACT.fastSongs) {
            return {
              ...a,
              title: 'A Long Made Up Song Title For The Service (Bb-B-C-D)',
              titleText: 'A Long Made Up Song Title For The Service (Bb-B-C-D)',
              ...(options.songKeysEdit ? { songItemId: 9001, fields: { ...a.fields, SONGITEMID: '9001', SONGKEYS: '' } } : {}),
            };
          }
          if (options.songKeysEdit && a.id === ACT.slowSongs) {
            return {
              ...a,
              title: 'Evening Worship Set',
              titleText: 'Evening Worship Set',
              songItemId: 9002,
              songKeys: 'Bb-B',
              fields: { ...a.fields, ACTIVITYTITLE: 'Evening Worship Set', SONGITEMID: '9002', SONGKEYS: 'Bb-B' },
            };
          }
          return a;
        }),
      };
    }
    if (options.empty) return { ...base, activities: [] };
    if (options.sections) {
      const sameDay = SAME_DAY[service.id];
      return {
        ...base,
        name: sameDay ? `MNL Sunday Service // December 13, 2026 // ${sameDay}` : base.name,
        ...(options.sections === 'before' && !options.sectionsOn ? {} : { sectionsEnabled: true as const }),
        // Each heading its own set time object, as a plan read from Rock has: the offline copy drops a shared one.
        activities: sceneActivities(base.activities, options.sections, service.start).map((activity) =>
          activity.section ? { ...activity, section: { ...activity.section } } : activity,
        ),
      };
    }
    // The compare toggles are the other services of the day, which are found by the date in the name (runsheet 542).
    const dated = SAME_DAY[service.id];
    if (options.compare && dated) return { ...base, name: `MNL Sunday Service // December 13, 2026 // ${dated}` };
    // Reordering renders start after the moves: the same activities in their new order, retimed.
    if (options.reorder?.moves?.length) {
      const moved = options.reorder.moves.reduce<PlanActivity[]>((rows, move) => moveTo(rows, move.from, move.to), base.activities);
      return { ...base, activities: retime(moved, service.start) };
    }
    if (!service.bare) return base;
    return { ...base, activities: base.activities.map((a) => ({ ...a, detail: '', people: a.people.map((p) => ({ ...p, names: [] })), teamNotes: a.teamNotes.map((n) => ({ ...n, value: '' })) })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, service, options.empty]);
  /** The S251 table shows the prep pencil and its day tag on the first activity, as an editor sees them before the service. */
  const prepOpt = options.prep ?? (options.songKeys && options.bulk ? { start: 23 * 60 + 30 } : undefined);
  const [prepStart, setPrepStart] = useState(prepOpt?.start ?? service.start);
  const { reshape } = options;
  const plan = useMemo(() => withStart(reshape ? reshape(planned) : planned, prepStart), [planned, prepStart, reshape]);
  const prep = useMemo<PrepHost | undefined>(() => {
    if (!prepOpt) return undefined;
    const event = service.time ? parseTimeToMinutes(service.time) : null;
    return {
      event,
      dateKey: service.schedule.dateKey,
      personId: prepOpt.personId,
      client: fixturePrepClient({ start: prepOpt.start ?? service.start, event, answer: prepOpt.answer, delayMs: 300 }),
      onStart: setPrepStart,
      initial: prepOpt.sheet,
    };
    // The made-up Rock lasts as long as the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { onWrite } = options;
  const actions = useMemo(() => {
    if (!canEdit) return undefined;
    const rows = fixtureActions(plan);
    if (!onWrite) return rows;
    return Object.fromEntries(
      Object.entries(rows).map(([name, run]) => [name, (input: never) => (onWrite(name), (run as (value: never) => unknown)(input))]),
    ) as unknown as typeof rows;
  }, [canEdit, plan, onWrite]);
  // The "Was" marks the last move left, read from the plan before and after it.
  const reorderStart = useMemo(() => {
    const moves = options.reorder?.moves;
    if (!moves?.length) return undefined;
    const base = fixturePlan({ canEdit, startMinutes: service.start, channelId: service.id }).activities;
    const before = moves.slice(0, -1).reduce<PlanActivity[]>((rows, move) => moveTo(rows, move.from, move.to), base);
    const last = moves[moves.length - 1];
    const after = moveTo(before, last.from, last.to);
    const records: MoveRecord[] = moves.map((move) => ({ ...move }));
    return { moved: records, was: timeChanges(before, after, service.start) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [roles, setRoles] = useState(plan.keyRoles);
  const [seen, setSeen] = useState(false);
  const offline = Boolean(options.offline);
  const save = useMemo<FieldSaveTransport>(() => {
    const transport = fixtureSave(options.saveFail ? 'fail' : options.conflict ? 'conflict' : 'ok');
    return onWrite ? (request) => (onWrite('saveField'), transport(request)) : transport;
  }, [options.conflict, options.saveFail, onWrite]);
  const songs = options.sections
    ? NO_SONGS
    : options.songKeysEdit
      ? {
          [ACT.fastSongs]: [{ id: 9001, title: 'Paper Lantern Road', key: 'G', bpm: 120 }],
          [ACT.slowSongs]: [{ id: 9002, title: 'Glass River Hymn Through The Long Quiet Evening Service', key: 'Ab', bpm: 68 }],
        }
      : options.songKeys
        ? MADE_UP_SONGS
        : (options.songs ?? FIXTURE_SONGS);
  const fixtureDraft = useMemo<DraftHost | undefined>(() => {
    if (options.draft) return options.draft;
    if (!options.songKeysEdit) return undefined;
    const siblingKeys = new Map<number, string>([[9001, ''], [9002, 'G']]);
    return {
      identity: null,
      tabs: null,
      send: async (input) => ({
        status: 'saved',
        items: [
          ...input.fields.map((f) => ({ target: { kind: 'field' as const, itemId: f.itemId, field: f.field }, state: 'stored' as const })),
          ...input.moves.map((m) => ({ target: { kind: 'move' as const, itemId: m.itemId }, state: 'stored' as const })),
        ],
        newIds: {},
        changes: input.fields.map((f) => ({
          kind: 'field' as const,
          itemId: f.itemId,
          field: f.field,
          fieldKind: f.field === 'SONGKEYS' ? ('songKeys' as const) : f.field === 'SONGITEMID' ? ('song' as const) : ('title' as const),
          before: f.baseValue ?? '',
          after: f.value,
          title: '',
        })),
        conflicts: [],
        history: { recorded: false, reason: 'unchanged' as const },
      }),
      otherServiceKeyTargets: (songItemId) =>
        siblingKeys.has(songItemId)
          ? [{ channelId: 2293, time: '4PM', itemId: 90000 + songItemId, songItemId, currentKeys: siblingKeys.get(songItemId) ?? '' }]
          : [],
      applyKeyToOtherService: async (target, keys) => {
        siblingKeys.set(target.songItemId, keys);
        return { ok: true };
      },
    };
  }, [options.draft, options.songKeysEdit]);
  const fixtureServices = useMemo(() => {
    if (!options.songKeysEdit) return undefined;
    const library = [
      { id: 9001, title: 'Paper Lantern Road', key: 'G', bpm: 120 },
      { id: 9002, title: 'Glass River Hymn Through The Long Quiet Evening Service', key: 'Ab', bpm: 68 },
      { id: 9003, title: 'Cedar Field Morning', key: 'B', bpm: 132 },
      { id: 9004, title: 'Quiet Orchard Hymn', key: 'C', bpm: 64 },
    ];
    return {
      searchPeople: async () => [],
      searchSongs: async (query: string) => {
        const q = query.trim().toLowerCase();
        return q ? library.filter((s) => s.title.toLowerCase().includes(q)) : library;
      },
    };
  }, [options.songKeysEdit]);
  const editing = useActivityEditing({
    plan,
    save,
    songs,
    services: fixtureServices ?? (options.songKeys ? MADE_UP_SERVICES : undefined),
    savedAt: '9:46 AM',
    offline,
    initial: {
      editingId: options.editorOpen,
      edits: options.queue ? QUEUE.slice(0, options.queue) : undefined,
      layout: options.bulk ? 'bulk' : undefined,
    },
  });
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const live = useLiveService({
    serviceId: service.id,
    canEdit,
    schedule: service.schedule,
    window: span,
    clock,
    frozenClock: true,
    initialEditing: options.editing,
  });
  useOpeningSteps(options);
  useGridSteps(options.grid);

  const historyClient = useMemo(() => fixtureHistoryClient(), []);
  const api = useMemo(() => fixtureServiceApi(), []);
  const otherServices = useContext(EditingFixtureContext)?.services;
  const [historyOpen, setHistoryOpen] = useState(Boolean(options.history));
  const historyItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setHistoryOpen(true) }],
    [],
  );
  const busy = Boolean(service.busy) && canEdit && !offline;
  const tab = options.entry === 'tab';

  return (
    <>
      <ServiceActionsHost
        plan={plan}
        api={api}
        time={service.time}
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        offline={offline}
        navigate={() => undefined}
        extraItems={canEdit ? historyItems : undefined}
        readFirst={live.readFirst}
        onAccount={tab ? shell?.openAccount : undefined}
      >
        {(parts) => (
          // Runsheet 542: the route's own host for another service's editor, over the made-up services.
          <OtherEditorMount compare={parts.compare} identity={null} services={otherServices} api={api} client={NO_AWARENESS} send={(input) => fixtureDraft!.send(input)}>
            {(other) => (
              <ServiceWorkspace
                editOther={other.editOther}
                onEditingChange={(id) => (id === null ? undefined : other.close())}
                plan={{ ...plan, keyRoles: roles }}
                title={options.sections && service.schedule.dateKey === null ? 'Sunday with sections' : service.title}
                time={service.time}
                date={service.date}
                sub={service.sub}
                savedAt="9:46 AM"
                songs={options.sections ? NO_SONGS : options.songKeys ? MADE_UP_SONGS : (options.songs ?? FIXTURE_SONGS)}
                compare={options.compare || (options.sections && service.schedule.dateKey !== null) ? parts.compare : undefined}
                actions={actions}
                offline={offline}
                roleOptions={ROLE_OPTIONS}
                onChangeRole={(name, value) => setRoles((prev) => prev.map((r) => (r.role === name ? { ...r, value } : r)))}
                {...editing}
                entry={tab ? 'tab' : 'link'}
                live={live}
                services={tab && role !== 'brisbane' ? TODAY_MANILA.map((id) => choice(SERVICES[id])) : undefined}
                onPickService={onPick}
                picked={picked}
                presence={busy ? <PresenceAvatars people={PRESENCE} /> : undefined}
                editing={busy && options.editorOpen !== ACT.sermon ? { [ACT.sermon]: 'Paolo Reyes' } : undefined}
                // The R6 grid renders start with the changes already seen (the prototype's grid has no change bar).
                changes={service.busy && !seen && !options.bulk ? fixtureChanges(() => setSeen(true)) : undefined}
                headerTools={parts.headerTools}
                moreItems={parts.moreItems}
                initial={{
                  expanded: options.expanded,
                  view: options.view,
                  disclosures: options.disclosures,
                  hideEarlier: options.hideEarlier,
                  swiped: options.swiped,
                  confirmDelete: options.confirmDelete,
                  reorder: options.reorder ? { selected: options.reorder.selected, carry: options.reorder.carry, ...reorderStart } : undefined,
                  tip: options.tip,
                  sheet: options.sheet,
                }}
                motionPreference={options.motion}
                draft={fixtureDraft}
                serviceHref={options.tabs?.href}
                navigate={options.tabs?.navigate}
                prep={prep}
              />
            )}
          </OtherEditorMount>
        )}
      </ServiceActionsHost>
      <VersionHistory
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        plan={plan}
        client={historyClient}
        readFirst={live.readFirst}
        now={HISTORY_NOW}
        timeZone={HISTORY_TIME_ZONE}
      />
    </>
  );
}

const USERS: Record<Role, { user: typeof MARA; rosterCount: number }> = {
  planner: { user: MARA, rosterCount: 1 },
  volunteer: { user: BEA, rosterCount: 3 },
  brisbane: { user: DAN, rosterCount: 0 },
};

/** The default service of the Runsheet tab: running, else next today, else the last (R10). */
function tabDefault(options: R6Options): ServiceId {
  if (options.service) return options.service;
  if (options.role === 'brisbane') return 'bne13';
  const clock = CLOCKS[options.clock ?? 'during'];
  const phases = TODAY_MANILA.map((id) => {
    const { window } = choice(SERVICES[id]);
    return { id, running: clock.minutes >= window.start && clock.minutes < window.end, upcoming: clock.minutes < window.start };
  });
  return (phases.find((p) => p.running) ?? phases.find((p) => p.upcoming) ?? phases[phases.length - 1]).id;
}

export function R6Screen(options: R6Options) {
  const role = options.role ?? 'planner';
  const [serviceId, setServiceId] = useState<ServiceId>(() => (options.entry === 'tab' ? tabDefault(options) : (options.service ?? 'sun9')));
  const [picked, setPicked] = useState(false);
  const { user, rosterCount } = USERS[role];
  const onPick = (id: number) => {
    const next = (Object.keys(SERVICES) as ServiceId[]).find((key) => SERVICES[key].id === id);
    if (!next || next === serviceId) return;
    setPicked(true);
    setServiceId(next);
  };
  return (
    <AppShell user={user} rosterCount={rosterCount} current="services">
      {/* A new service is a new visit, as on the real route. */}
      <Workspace key={serviceId} options={options} serviceId={serviceId} picked={picked} onPick={onPick} />
    </AppShell>
  );
}

/** R6-P18 "No service today": the revision 5 empty state, unchanged. */
export function R6NoServiceToday() {
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <NoServiceToday next={{ title: 'Sunday Service', dateKey: '2026-12-20', time: '9:00 AM' }} />
    </AppShell>
  );
}

/** R6-P19 "Loading": the workspace header of the running service over the timeline skeleton. */
export function R6Loading() {
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <WorkspaceSkeleton
        back={false}
        title={
          <>
            Sunday Service <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
          </>
        }
        sub={
          <>
            <span className="v3-ws-live">
              <SignalIcon aria-hidden="true" className="v3-ic-s" />
              Live
            </span>{' '}
            · <span className="v3-ws-narrow">9:00 AM · </span>
            <span className="v3-ws-date-live">Sun 13 Dec · </span>Manila · Main Auditorium
          </>
        }
      />
    </AppShell>
  );
}
