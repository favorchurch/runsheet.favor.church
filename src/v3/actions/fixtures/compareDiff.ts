import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServiceActionsApi, ServiceOption } from '../types';
import { STEADFAST } from './data';

/**
 * The issue 323 design fixture (prototype data.js, rev 2): a 21-activity Sunday plan and five other
 * services with title-only, content-only, both, added, removed, moved, likely-same and duration
 * changes. All names are fictional.
 */

const COLUMNS: ServicePlan['columns'] = [
  { key: 'PLATFORM', name: 'People', kind: 'person' },
  { key: 'DESCRIPTION', name: 'Detail', kind: 'richText' },
  { key: 'BAND', name: 'Band', kind: 'richText' },
  { key: 'LED WALL', name: 'LED / Live screens', kind: 'richText' },
  { key: 'OVERLAYBROADCAST', name: 'Overlay / Broadcast', kind: 'richText' },
  { key: 'LIGHTING', name: 'Lighting', kind: 'richText' },
  { key: 'AUDIO', name: 'Audio', kind: 'richText' },
];

const NOTE_KEYS = { band: 'BAND', led: 'LED WALL', ovl: 'OVERLAYBROADCAST', light: 'LIGHTING', audio: 'AUDIO' } as const;

interface Act {
  k: string;
  title: string;
  dur: number;
  ppl?: string;
  detail?: string;
  band?: string;
  led?: string;
  ovl?: string;
  light?: string;
  audio?: string;
}

const BASE: Act[] = [
  { k: 'huddle', title: 'Runsheet Huddle', dur: 10, ppl: 'Mara Santos', detail: 'Service Producer walks the full flow with all team heads at the tech booth.' },
  { k: 'allin', title: 'All-In Huddle', dur: 15, ppl: 'Paolo Reyes', detail: 'Vision, prayer and reminders. Everyone in the main auditorium.', audio: 'Handheld 1 for huddle lead' },
  { k: 'prep', title: 'All Teams Prep, Doors Open', dur: 5, detail: 'Final checks. Hosts to stations.', light: 'House lights 80%' },
  { k: 'doors', title: 'Doors Open', dur: 26, led: 'Welcome loop', audio: 'Walk-in playlist' },
  { k: 'preroll', title: 'Pre-roll Starts', dur: 4, led: 'Countdown video (4:00)', light: 'House to 30% at 1:00' },
  { k: 'joy', title: 'Joy to the World (D)', dur: 5, ppl: 'Ana Lopez, Carlo Mendoza', band: 'Full band. Kick in on bar 5.' },
  { k: 'manger', title: 'Manger Throne (B)', dur: 6, ppl: 'Ana Lopez', band: 'Pads under the intro. Build at chorus 2.', light: 'Blue wash, slow sweep' },
  { k: 'mc1', title: 'MC1', dur: 3, ppl: 'Liza Ramos', detail: 'Welcome and invite for prayer.' },
  { k: 'ocome', title: 'O Come All Ye Faithful (G)', dur: 5, ppl: 'Hannah Lim', band: 'Acoustic start. Full band from verse 2.', led: 'Lyrics over candle loop' },
  { k: 'silent', title: 'Silent Night (A)', dur: 5, ppl: 'Hannah Lim', band: 'Keys and vocals only.' },
  {
    k: 'mc2',
    title: 'MC2',
    dur: 5,
    ppl: 'Migs Fernandez',
    detail: '<ul><li>Pray out of worship</li><li>Tithes and offerings</li><li>New people welcome</li><li>Next steps: <b>Grow Class</b> starts 10 January</li></ul>',
  },
  { k: 'baptism', title: 'Baptism Video', dur: 3, led: 'Baptism stories, 2:45' },
  { k: 'jam', title: 'Just A Minute', dur: 1 },
  { k: 'kids', title: 'Kids Christmas Item', dur: 4, ppl: 'Kids Church', detail: 'Kids enter from stage left. Two songs.' },
  {
    k: 'sermon',
    title: 'Sermon',
    dur: 45,
    ppl: 'Ptr. Noel Aquino',
    detail: 'Rooted, part 3: Deep water. Scripture slides in ProPresenter folder "Rooted 3". Two video clips, cued by the preacher saying "let’s watch".',
    ovl: 'Lower third: Ptr. Noel Aquino',
    light: 'Stage wash 70%, house 30%',
  },
  { k: 'altar', title: 'Ministry Time and Salvation Altar Call', dur: 15, ppl: 'Ptr. Noel Aquino, Ana Lopez', detail: 'Band returns quietly at the preacher’s cue. Prayer team to the front.' },
  { k: 'offering', title: 'Offering', dur: 4, ppl: 'Migs Fernandez', detail: 'Giving slide with QR code.' },
  { k: 'ann', title: 'Announcements', dur: 3, ppl: 'Liza Ramos', detail: 'Christmas Eve service times. Year-end giving.' },
  { k: 'wrap', title: 'Wrap-up and Dismissal', dur: 2, ppl: 'Liza Ramos' },
  { k: 'post', title: 'Post-service Playlist', dur: 10, audio: 'Christmas playlist B' },
  { k: 'debrief', title: 'Team Debrief', dur: 10, ppl: 'Mara Santos', detail: 'Wins, fixes and handover to the next service team.' },
];

interface Variant {
  id: number;
  name: string;
  time: string;
  start: number;
  patch?: Record<string, Partial<Act>>;
  remove?: string[];
  add?: Array<{ after: string; act: Act }>;
  /** Moves an activity to just before another. */
  order?: Record<string, string>;
}

export const DIFF_SOURCE_ID = 3301;

/** `notes=long`: notes long enough to show how a narrow column wraps. Made-up text. */
const LONG: Record<string, Partial<Act>> = {
  // The same in every service, so it reads once across the columns.
  huddle: {
    detail:
      'Service Producer walks the full flow with all team heads at the tech booth, then confirms every cue with the livestream, lighting and host team leads before anyone leaves for their stations.',
  },
  manger: {
    band: '<p><b>Keys, tracks and drums lead the song</b></p><ul><li>Pads under the intro, building through chorus two</li><li>Electric guitar on the intro lines only</li><li>Acoustic rhythm all the way through</li><li>Punchy drums balanced with bass</li></ul>',
    light: 'Blue wash with a slow sweep across the backdrop, holding at half brightness until the bridge builds, then opening up fully for the last chorus.',
  },
};

/** Added to a long note in every service but the first, so long values also show differences. */
const LONG_EXTRA: Record<string, Partial<Act>> = {
  manger: { band: '<ul><li>Backing vocals join before and after the bridge</li></ul>' },
};

function longNotes(act: Act, first: boolean): Act {
  const long = LONG[act.k];
  if (!long) return act;
  const extra = first ? {} : (LONG_EXTRA[act.k] ?? {});
  return { ...act, ...long, ...(extra.band ? { band: long.band + extra.band } : {}) };
}

const VARIANTS: Variant[] = [
  { id: DIFF_SOURCE_ID, name: 'MNL Sunday Service // December 13, 2026 // 9AM', time: '9AM', start: 480 },
  {
    id: 3302,
    name: 'MNL Sunday Service // December 13, 2026 // 11AM',
    time: '11AM',
    start: 600,
    patch: {
      manger: { title: 'Manger Throne (Bb)' },
      mc1: { ppl: 'Migs Fernandez' },
      ocome: { title: 'O Come All Ye Faithful (A)', band: 'Acoustic start. Full band from chorus 1.' },
      mc2: { detail: '<ul><li>Pray out of worship</li><li>Tithes and offerings with the QR slide</li><li>New people welcome</li></ul>' },
      kids: { title: 'Kids Choir Special' },
      sermon: { dur: 42, ovl: '<b>Lower third:</b> Ptr. Noel Aquino', light: 'Stage wash 70%, house 20%' },
    },
    remove: ['baptism'],
    add: [{ after: 'mc2', act: { k: 'dedication', title: 'Child Dedication', dur: 6, ppl: 'Ptr. Noel Aquino', detail: 'Two families. Parents come up from the front row.', led: 'Family names slide' } }],
    order: { ann: 'offering' },
  },
  {
    id: 3303,
    name: 'MNL Sunday Service // December 13, 2026 // 4PM',
    time: '4PM',
    start: 900,
    patch: { manger: { title: 'Manger Throne (Bb)' }, silent: { title: 'Silent Night (G)', band: 'Keys, cello and vocals only.' } },
  },
  { id: 3304, name: 'MNL Sunday Service // December 13, 2026 // 6:30PM', time: '6:30PM', start: 1050 },
  { id: 3305, name: 'MNL Sunday Service // December 6, 2026 // 9AM', time: '9AM', start: 480, patch: { joy: { title: 'Joy to the World (C)' } }, remove: ['kids', 'baptism'] },
  { id: 3306, name: 'BNE Sunday Service // December 13, 2026 // 9AM', time: '9AM', start: 480, patch: { mc1: { ppl: 'Tess Walker' }, mc2: { ppl: 'Tess Walker' } }, remove: ['kids'] },
];

function activityOf(act: Act, index: number, startMinutes: number): PlanActivity {
  const teamNotes = Object.entries(NOTE_KEYS)
    .filter(([field]) => act[field as keyof typeof NOTE_KEYS])
    .map(([field, key]) => ({ key, name: COLUMNS.find((c) => c.key === key)!.name, value: act[field as keyof typeof NOTE_KEYS] ?? '' }));
  const people = act.ppl ? [{ key: 'PLATFORM', name: 'People', names: act.ppl.split(', ') }] : [];
  return {
    id: 9000 + index,
    order: index,
    title: act.title,
    titleText: act.title,
    durationMinutes: act.dur,
    plannedStartMinutes: startMinutes,
    plannedEndMinutes: startMinutes + act.dur,
    songItemId: null,
    detail: act.detail ?? '',
    people,
    teamNotes,
    fields: {},
  } as unknown as PlanActivity;
}

function planOf(variant: Variant, same = false, long = false): ServicePlan {
  const list = BASE.filter((a) => same || !(variant.remove ?? []).includes(a.k))
    .map((a) => ({ ...a, ...(same ? {} : (variant.patch?.[a.k] ?? {})) }))
    .map((a) => (long ? longNotes(a, same || variant.id === DIFF_SOURCE_ID) : a));
  if (!same) {
    for (const { after, act } of variant.add ?? []) list.splice(list.findIndex((a) => a.k === after) + 1, 0, { ...act });
    for (const [k, before] of Object.entries(variant.order ?? {})) {
      const [item] = list.splice(
        list.findIndex((a) => a.k === k),
        1,
      );
      list.splice(
        list.findIndex((a) => a.k === before),
        0,
        item,
      );
    }
  }
  let at = variant.start;
  const activities = list.map((act, index) => {
    const made = activityOf(act, index, at);
    at += act.dur;
    return made;
  });
  return { ...fixturePlan({ canEdit: true, channelId: variant.id, startMinutes: variant.start }), name: variant.name, columns: COLUMNS, activities };
}

export const DIFF_SERVICES: ServiceOption[] = VARIANTS.map((v) => ({ channelId: v.id, name: v.name, time: v.time }));

/** The 9AM plan the design compares from. */
export function diffSourcePlan(long = false): ServicePlan {
  return planOf(VARIANTS[0], false, long);
}

export interface DiffColumns {
  /** Services whose read never settles. */
  loading?: readonly number[];
  /** Services whose first read fails. */
  failed?: readonly number[];
  long?: boolean;
}

/** Reads for the design states: s=loading holds reads open, s=failed fails the first added service once, s=same copies 9AM. */
export function diffServiceApi(
  state: '' | 'loading' | 'failed' | 'same',
  firstWith?: number,
  columns: DiffColumns = {},
): Pick<ServiceActionsApi, 'listServices' | 'loadPlan' | 'loadSong'> {
  const failing = new Set(columns.failed);
  if (state === 'failed' && firstWith !== undefined) failing.add(firstWith);
  return {
    listServices: async () => ({ success: true, services: DIFF_SERVICES }),
    loadPlan: async (channelId) => {
      const variant = VARIANTS.find((v) => v.id === channelId);
      if (!variant) return { success: false, error: 'Not found', notFound: true };
      if ((state === 'loading' && channelId !== DIFF_SOURCE_ID) || columns.loading?.includes(channelId)) return new Promise(() => undefined);
      if (failing.delete(channelId)) return { success: false, error: 'No access' };
      return { success: true, plan: planOf(variant, state === 'same' && channelId !== DIFF_SOURCE_ID, columns.long) };
    },
    loadSong: async () => ({ success: true, song: STEADFAST }),
  };
}
