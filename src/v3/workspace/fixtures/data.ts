import type { ActivitySnapshot, PlanActivity, PlanKeyRole, ServicePlan } from '@/lib/v3/plan/types';
import { sectionToStored } from '@/lib/v3/plan/sections';
import { retime } from '../model';
import type { WorkspaceActions, WorkspaceChanges, WorkspaceSong } from '../types';

/** Fixture data for the service workspace renders (SPEC section 9). All names are fictional. */

const COLUMNS: ServicePlan['columns'] = [
  { key: 'PLATFORM', name: 'Anchor / Preacher', kind: 'person' },
  { key: 'DESCRIPTION', name: 'Detail', kind: 'richText' },
  { key: 'MAININSTRUMENT', name: 'Main instrument', kind: 'richText' },
  { key: 'LED WALL', name: 'LED / Live screens', kind: 'richText' },
  { key: 'OVERLAYBROADCAST', name: 'Overlay / Broadcast', kind: 'richText' },
  { key: 'LIGHTING', name: 'Lighting', kind: 'richText' },
  { key: 'AUDIO', name: 'Audio', kind: 'richText' },
];

interface Row {
  title: string;
  dur: number;
  people?: string[];
  detail?: string;
  band?: string;
  screens?: string;
  broadcast?: string;
  lighting?: string;
  audio?: string;
}

const SUNDAY: Row[] = [
  { title: 'Runsheet Huddle', dur: 10, people: ['Mara Santos'], detail: 'Service Producer walks the full flow with all team heads at the tech booth.' },
  { title: 'All-In Huddle', dur: 15, people: ['Paolo Reyes'], detail: 'Vision, prayer and reminders. Everyone in the main auditorium.', audio: 'Handheld 1 for huddle lead' },
  { title: 'All Teams Prep, Doors Open', dur: 5, detail: 'Final checks. Hosts to stations.', lighting: 'House lights 80%', audio: 'Walk-in playlist at low level' },
  { title: 'Doors Open', dur: 26, screens: 'Welcome loop', broadcast: 'Holding slate', lighting: 'Warm wash, house 80%', audio: 'Walk-in playlist' },
  { title: 'Pre-roll Starts', dur: 4, screens: 'Countdown video (4:00)', broadcast: 'Countdown, stream goes live', lighting: 'House to 30% at 1:00', audio: 'Video playback' },
  {
    title: 'Fast Songs',
    dur: 15,
    people: ['Ana Lopez', 'Carlo Mendoza'],
    band: 'Electric guitar lead, full band',
    screens: 'Lyrics, IMAG wide',
    broadcast: 'Lyrics lower third',
    lighting: 'High energy looks, haze on',
    audio: 'Full band mix',
  },
  {
    title: 'MC1',
    dur: 3,
    people: ['Liza Ramos'],
    detail: 'Welcome and invite for prayer.',
    band: 'Keys pad in G',
    screens: 'Welcome slide',
    broadcast: 'Name super: Liza Ramos',
    lighting: 'Front wash only',
    audio: 'Handheld 2',
  },
  {
    title: 'Slow Songs',
    dur: 20,
    people: ['Ana Lopez', 'Hannah Lim'],
    band: 'Keys lead, acoustic guitar',
    screens: 'Lyrics, IMAG close',
    broadcast: 'Lyrics lower third',
    lighting: 'Slow fades, blue and amber',
    audio: 'Vocals forward, pads under',
  },
  {
    title: 'MC2',
    dur: 5,
    people: ['Migs Fernandez'],
    detail:
      '<p>Pray out of worship</p><ul><li>Tithes and offerings</li><li>New people welcome</li><li><strong>Next steps:</strong> Grow Class starts 10 January</li></ul>',
    band: 'Keys pad continues',
    screens: 'Giving slide, then Next Steps slide',
    broadcast: 'Giving QR lower third',
    lighting: 'House to 50%',
    audio: 'Handheld 2, pad under',
  },
  { title: 'Just A Minute', dur: 1, screens: 'Just A Minute video (1:04)', broadcast: 'Video', lighting: 'House to 20%', audio: 'Video playback' },
  {
    title: 'Sermon',
    dur: 45,
    people: ['Ptr. Noel Aquino'],
    detail:
      '<p><strong>Rooted, part 3: Deep water.</strong> Scripture slides in ProPresenter folder "Rooted 3". Two video clips, cued by the preacher saying "let\'s watch".</p>',
    screens: 'Sermon slides, IMAG',
    broadcast: 'Scripture lower thirds, name super at start',
    lighting: 'Preach look',
    audio: 'Headset 1, backup handheld on lectern',
  },
  {
    title: 'Ministry Time and Salvation Altar Call',
    dur: 15,
    people: ['Ptr. Noel Aquino', 'Ana Lopez'],
    detail: "Band returns quietly at the preacher's cue. Prayer team to the front.",
    band: 'Keys and acoustic, "Even Here" reprise in C',
    screens: 'Response slide',
    broadcast: 'Wide shot, no lyrics',
    lighting: 'Slow fade to worship look',
    audio: 'Headset 1 stays live',
  },
  {
    title: 'Wrap-up and Announcements',
    dur: 2,
    people: ['Liza Ramos'],
    detail: 'Christmas Eve service times. Dismiss.',
    screens: 'Christmas Eve slide',
    broadcast: 'End slate after dismiss',
    lighting: 'House to 100%',
    audio: 'Handheld 2, walk-out playlist',
  },
];

function activity(row: Row, index: number): PlanActivity {
  const notes: Array<[string, string, string | undefined]> = [
    ['MAININSTRUMENT', 'Main instrument', row.band],
    ['LED WALL', 'LED / Live screens', row.screens],
    ['OVERLAYBROADCAST', 'Overlay / Broadcast', row.broadcast],
    ['LIGHTING', 'Lighting', row.lighting],
    ['AUDIO', 'Audio', row.audio],
  ];
  return {
    id: index + 1,
    order: index,
    title: row.title,
    titleText: row.title,
    durationMinutes: row.dur,
    plannedStartMinutes: 0,
    plannedEndMinutes: 0,
    songItemId: null,
    detail: row.detail ?? '',
    people: [{ key: 'PLATFORM', label: 'Anchor / Preacher', names: row.people ?? [] }],
    teamNotes: notes.map(([key, label, value]) => ({ key, label, value: value ?? '' })),
    fields: {},
  };
}

/** Activity ids in the Sunday fixture, by title. */
export const ACT = {
  teamsPrep: 3,
  doorsOpen: 4,
  preRoll: 5,
  fastSongs: 6,
  mc1: 7,
  slowSongs: 8,
  mc2: 9,
  justAMinute: 10,
  sermon: 11,
  ministry: 12,
  wrapUp: 13,
} as const;

const ROLE_NAMES: Array<[string, string]> = [
  ['Service Director', 'Paolo Reyes'],
  ['Service Producer', 'Mara Santos'],
  ['Assistant Service Producers', ''],
  ['Stage Manager Captain', 'Carlo Mendoza'],
  ['Assistant Stage Managers', 'Migs Fernandez'],
  ['Music Director', 'Hannah Lim'],
  ['Offstage Director', 'Tess Navarro-Villaseñor'],
  ['Worship Leaders', 'Ana Lopez'],
  ['Host Core Cap', 'Liza Ramos'],
  ['Security Lead', ''],
];

/** Each role's own team in Rock's Group Scheduler for service 565, the shape the server builds. */
const ROLE_ROSTER_URL: Record<string, string> = {
  'Service Director': 'https://rock.favor.church/GroupScheduler/19100?ScheduleIds=565&LocationIds=475',
  'Service Producer': 'https://rock.favor.church/GroupScheduler/19109?ScheduleIds=565&LocationIds=661',
  'Assistant Service Producers': 'https://rock.favor.church/GroupScheduler/19109?ScheduleIds=565&LocationIds=662',
  'Stage Manager Captain': 'https://rock.favor.church/GroupScheduler/19100?ScheduleIds=565&LocationIds=479',
  'Assistant Stage Managers': 'https://rock.favor.church/GroupScheduler/19100?ScheduleIds=565&LocationIds=480',
  'Music Director': 'https://rock.favor.church/GroupScheduler/19095?ScheduleIds=565&LocationIds=794',
  'Offstage Director': 'https://rock.favor.church/GroupScheduler/19095?ScheduleIds=565&LocationIds=498,499',
  'Worship Leaders': 'https://rock.favor.church/GroupScheduler/19095?ScheduleIds=565&LocationIds=799,800',
  'Host Core Cap': 'https://rock.favor.church/GroupScheduler/19096?ScheduleIds=565&LocationIds=524',
  // Security Lead: no link, to cover a linked role whose team is not known.
};
export const SERVICE_ROSTER_URL =
  'https://rock.favor.church/GroupScheduler?GroupIds=19100,19109,19095,19096&ScheduleIds=565';

export function fixtureRoles(state: PlanKeyRole['state']): PlanKeyRole[] {
  return ROLE_NAMES.map(([role, value]) => ({
    role,
    value,
    state,
    ...(state === 'linked' && ROLE_ROSTER_URL[role] ? { rosterUrl: ROLE_ROSTER_URL[role] } : {}),
  }));
}

export const ROLE_OPTIONS: Record<string, string[]> = Object.fromEntries(
  ROLE_NAMES.map(([role]) => [role, ['Mara Santos', 'Paolo Reyes', 'Carlo Mendoza', 'Tess Navarro-Villaseñor', 'Migs Fernandez', 'Liza Ramos']]),
);

export interface FixturePlanOptions {
  canEdit: boolean;
  roles?: PlanKeyRole['state'];
  startMinutes?: number;
  entitled?: boolean;
  empty?: boolean;
  channelId?: number;
  /** The runsheet's channel name, for renders that read campus and date from it. */
  name?: string;
}

export function fixturePlan({ canEdit, roles = 'linked', startMinutes = 8 * 60, entitled = canEdit, empty = false, channelId = 2291, name = 'Sunday Service' }: FixturePlanOptions): ServicePlan {
  const activities = empty ? [] : retime(SUNDAY.map(activity), startMinutes);
  return {
    channelId,
    name,
    subtitle: 'Main Auditorium',
    serviceStart: '',
    serviceStartMinutes: startMinutes,
    plannedEndMinutes: activities.length ? activities[activities.length - 1].plannedEndMinutes : startMinutes,
    canEdit,
    columns: COLUMNS,
    activities,
    keyRoles: fixtureRoles(roles),
    ...(roles === 'linked' ? { rosterUrl: SERVICE_ROSTER_URL } : {}),
    ...(entitled ? { preacherNotes: [{ name: 'Rooted-part-3-deep-water-notes.pdf', path: 'fixture/rooted-3.pdf', size: 219_136 }] } : {}),
    loadedAt: '2026-12-13T01:46:00.000Z',
  };
}

const SONG = (id: string, title: string, key: string, bpm: number): WorkspaceSong => ({ id, title, key, bpm });

export const FIXTURE_SONGS: Record<number, WorkspaceSong[]> = {
  [ACT.fastSongs]: [SONG('s1', 'Morning Mercies', 'G', 128), SONG('s2', 'Higher Than the Hills', 'A', 134), SONG('s3', 'Alive in Us', 'B', 140)],
  [ACT.slowSongs]: [SONG('s4', 'Steadfast', 'D', 68), SONG('s5', 'Anchor of My Soul', 'E', 72), SONG('s6', 'Even Here', 'C', 64)],
};

export function fixtureChanges(onMarkSeen?: () => void): WorkspaceChanges {
  return {
    latest: '12 min ago',
    onMarkSeen,
    items: [
      { itemId: ACT.sermon, title: 'Sermon', text: 'Duration 42 min to 45 min', by: 'Paolo Reyes', when: '12 min ago' },
      { itemId: ACT.ministry, title: 'Ministry Time and Salvation Altar Call', text: 'Starts 10:29 AM, was 10:26 AM', by: 'Paolo Reyes', when: '12 min ago', shift: true },
      { itemId: ACT.wrapUp, title: 'Wrap-up and Announcements', text: 'Starts 10:44 AM, was 10:41 AM', by: 'Paolo Reyes', when: '12 min ago', shift: true },
      { itemId: ACT.mc2, title: 'MC2', text: 'Detail updated', by: 'Mara Santos', when: '29 min ago' },
    ],
  };
}

/**
 * In-memory stand-ins for the plan actions: every write succeeds with a fresh id and the fixture
 * keeps its own row order so Undo puts a deleted activity back where it was. Nothing leaves the
 * browser.
 */
export function fixtureActions(plan: Pick<ServicePlan, 'activities'>): WorkspaceActions {
  let nextId = 1000;
  let order = plan.activities.map((a) => a.id);
  const history = { recorded: false, reason: 'unconfigured' as const };
  const saved = (itemId: number) => Promise.resolve({ status: 'saved' as const, itemId, history });
  const insertAt = (index: number, id: number) => {
    order = [...order.slice(0, index), id, ...order.slice(index)];
  };
  return {
    addActivity: ({ afterItemId }) => {
      const id = nextId++;
      insertAt(afterItemId === null ? 0 : order.indexOf(afterItemId) + 1 || order.length, id);
      return saved(id);
    },
    moveActivity: ({ itemId, direction, passing, whole }) => {
      const i = order.indexOf(itemId);
      // As the server: nothing is written when the activities to be passed are not there.
      const step = direction === 'up' ? -1 : 1;
      if (passing?.some((id, n) => i < 0 || order[i + step * (n + 1)] !== id)) {
        return Promise.resolve({ status: 'failed' as const, reason: 'conflict' as const, error: 'The order changed since this move was made, so it was not applied.' });
      }
      const j = i + step * (whole ? (passing?.length ?? 1) : 1);
      if (i >= 0 && j >= 0 && j < order.length) {
        order = order.filter((id) => id !== itemId);
        order.splice(j, 0, itemId);
      }
      return saved(itemId);
    },
    duplicateActivity: ({ itemId }) => {
      const id = nextId++;
      insertAt(order.indexOf(itemId) + 1, id);
      return saved(id);
    },
    deleteActivity: ({ itemId }) => {
      const position = order.indexOf(itemId);
      const restore: ActivitySnapshot = {
        title: '',
        durationMinutes: 0,
        songItemId: null,
        attributeValues: {},
        afterItemId: position > 0 ? order[position - 1] : null,
        position: Math.max(position, 0),
      };
      order = order.filter((id) => id !== itemId);
      return Promise.resolve({ status: 'saved' as const, itemId, restore, history });
    },
    restoreActivity: ({ snapshot }) => {
      const id = nextId++;
      const after = snapshot.afterItemId === null ? -1 : order.indexOf(snapshot.afterItemId);
      insertAt(after >= 0 ? after + 1 : Math.min(snapshot.position, order.length), id);
      return saved(id);
    },
    // As the server: the values are stored, a new heading gets an id, and the answer says how to take it back.
    applySectionChange: ({ fields, insert, remove }) => {
      const made = insert ? nextId++ : null;
      if (insert && made !== null) {
        const at = insert.beforeItemId === null ? -1 : order.indexOf(insert.beforeItemId);
        insertAt(at < 0 ? order.length : at, made);
      }
      if (remove) order = order.filter((id) => id !== remove.itemId);
      return Promise.resolve({
        status: 'saved' as const,
        saved: fields.map(({ itemId, field, value }) => ({ itemId, field, value })),
        insertedItemId: made,
        inverse: {
          fields: fields.map(({ itemId, field, baseValue, value }) => ({ itemId, field, baseValue: value, value: baseValue ?? '' })),
          ...(insert && made !== null ? { remove: { itemId: made, title: insert.title, section: sectionToStored(insert.section) } } : {}),
        },
        history,
      });
    },
  };
}
