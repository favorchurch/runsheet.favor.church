/**
 * A made-up Rock and made-up people for the Global view tests of runsheet 543 C. Every name, id and
 * note here is invented. The reads answer from the channels below; every write is a bare jest.fn, so
 * a test can prove that none happened.
 */
import { jest } from '@jest/globals';
import { globalRunsheetGuid } from '@/lib/v3/global/identity';

export const SCHEDULE_ID = 801;
export const SECRET = 'SECRET sermon outline';
/** Notes kept as item columns, one known by its key and one by its name. */
export const ITEM_SECRET = 'SECRET column outline';
export const SPEAKER = 'Ana Madeup';
export const DIRECTOR = 'Dana Madeup';

export interface Channel {
  Id: number;
  Name: string;
  Guid: string;
  ContentChannelTypeId: number;
  ForeignId?: number | null;
  AttributeValues?: Record<string, { Value: string }>;
}

const notes = JSON.stringify([{ name: SECRET, path: 'BinaryFile/11111111-1111-4111-8111-111111111111' }]);

function channel(Id: number, Name: string, extra: Partial<Channel> = {}): Channel {
  return { Id, Name, Guid: `00000000-0000-4000-8000-${String(Id).padStart(12, '0')}`, ContentChannelTypeId: 13, AttributeValues: { PreacherNotes: { Value: notes } }, ...extra };
}

export const global = (Id: number, date: string, name: string, extra: Partial<Channel> = {}) =>
  channel(Id, name, { Guid: globalRunsheetGuid(SCHEDULE_ID, date), ...extra });

export const GLOBAL_TITLE = 'Global Prayer Night // December 27, 2026 // 6PM';
export const NEXT_GLOBAL_TITLE = 'Global Prayer Night // January 3, 2027 // 6PM';
export const HALF_TITLE = 'Global Prayer Night // January 10, 2027 // 6PM';
export const HALF_TODAY_TITLE = 'Global Half Made // December 27, 2026 // 6PM';
export const PAST_TITLE = 'Global Old Night // December 20, 2026 // 6PM';
export const LATE_TITLE = 'Global Watch Night // December 31, 2026 // 11PM';

export const CHANNELS: Channel[] = [
  global(500, '2026-12-27', GLOBAL_TITLE),
  global(501, '2027-01-03', NEXT_GLOBAL_TITLE),
  global(502, '2027-01-10', HALF_TITLE, { ForeignId: 424242 }),
  channel(503, HALF_TODAY_TITLE, { ForeignId: 424243 }),
  channel(504, LATE_TITLE),
  channel(505, PAST_TITLE),
  channel(510, 'MNL Crowne // December 27, 2026 // 10AM'),
  channel(520, 'BNE Central // December 27, 2026 // 9AM'),
  channel(530, 'MNL Kids Crowne // December 27, 2026 // 10AM'),
];

const item = (Id: number, Order: number, title: string, minutes: string, person: string) => ({
  Id,
  Order,
  Title: title,
  AttributeValues: {
    ACTIVITYTITLE: { Value: title },
    DURATION: { Value: minutes },
    PLATFORM: { Value: person },
    DESCRIPTION: { Value: 'Team detail' },
    PREACHERNOTES: { Value: ITEM_SECRET },
    SERMON: { Value: ITEM_SECRET },
  },
});

export const ITEMS = [
  item(11, 1, 'Welcome', '10', SPEAKER),
  item(12, 2, 'Prayer', '20', SPEAKER),
  item(13, 3, 'Roster: Service Director', '0', DIRECTOR),
];

const ATTRIBUTES = [
  { Id: 1, Key: 'ACTIVITYTITLE', Name: 'Activity', FieldTypeId: 1 },
  { Id: 2, Key: 'PLATFORM', Name: 'Anchor / Preacher', FieldTypeId: 18 },
  { Id: 3, Key: 'DESCRIPTION', Name: 'Detail', FieldTypeId: 1 },
  { Id: 4, Key: 'PREACHERNOTES', Name: 'Outline', FieldTypeId: 1 },
  { Id: 5, Key: 'SERMON', Name: 'Preacher Notes', FieldTypeId: 1 },
];

const SCHEDULES = [
  {
    Id: SCHEDULE_ID,
    Name: 'Global Prayer Night',
    CategoryId: 644,
    IsActive: true,
    iCalendarContent: 'BEGIN:VEVENT\nDTSTART:20261227T180000\nRRULE:FREQ=WEEKLY;BYDAY=SU\nEND:VEVENT',
  },
];

/** Answers a Rock GET from the made-up records. */
export async function answer(url: string, params?: Record<string, unknown>): Promise<unknown> {
  const filter = String(params?.$filter ?? '');
  const one = /^\/ContentChannels\/(\d+)$/.exec(url);
  if (one) {
    const found = CHANNELS.find(({ Id }) => Id === Number(one[1]));
    if (!found) throw new Error('Rock API error: 404');
    return found;
  }
  if (url === '/ContentChannels') {
    const guids = [...filter.matchAll(/Guid eq guid'([^']+)'/g)].map((match) => match[1]);
    if (guids.length) return CHANNELS.filter(({ Guid }) => guids.includes(Guid));
    const names = [...filter.matchAll(/Name eq '([^']+)'/g)].map((match) => match[1]);
    if (names.length) return CHANNELS.filter(({ Name }) => names.includes(Name));
    return CHANNELS.map(({ AttributeValues: _notLoaded, ...row }) => row);
  }
  if (url === '/ContentChannelItems') return ITEMS;
  if (url === '/Attributes') return ATTRIBUTES;
  if (url === '/Categories') return [{ Id: 171, ParentCategoryId: null }, { Id: 644, ParentCategoryId: 171 }];
  if (url === '/Schedules') return SCHEDULES;
  return [];
}

export const rockFetchMock = {
  RockHttpError: class extends Error {},
  rockGet: jest.fn(answer),
  rockGetPublic: jest.fn(answer),
  rockPost: jest.fn(async () => null),
  rockPatch: jest.fn(async () => null),
  rockPut: jest.fn(async () => null),
  rockDelete: jest.fn(async () => null),
  rockFetch: jest.fn(async () => null),
};

export function writes(): unknown[] {
  const { rockPost, rockPatch, rockPut, rockDelete } = rockFetchMock;
  return [rockPost, rockPatch, rockPut, rockDelete].flatMap((write) => write.mock.calls);
}

const CAMPUS_ID = { MNL: 1, BNE: 2, SEL: 3 } as const;
export type Campus = keyof typeof CAMPUS_ID;

function person(campus: Campus, rolesMap: Record<string, string[]>, access: Record<string, unknown> = {}) {
  return {
    personId: 700,
    contact: { id: 700, fullName: 'Test Madeup', campusId: CAMPUS_ID[campus] },
    rolesMap,
    access: { campusIds: [CAMPUS_ID[campus]], runsheetCampuses: [campus], runsheetEditCampuses: [], ...access },
  };
}

/** A Ministry Team member: sees the campus's services and edits nothing. */
export const campusViewer = (campus: Campus) => person(campus, { viewer: ['20001'] });
export const campusEditor = (campus: Campus) =>
  person(campus, { editor: ['7001'], viewer: ['7001'] }, { runsheetEditCampuses: [campus], teamRunsheetCampuses: [campus] });
/** A volunteer who only sees the one service they are rostered on; the campus scope alone gives nothing. */
export const rosteredOnly = (...keys: string[]) => person('MNL', { rosteredViewer: keys });
export const SUNDAY_KEY = 'MNL:2026-12-27:10:00:00';
export const GLOBAL_KEY = `global:${SCHEDULE_ID}:2026-12-27`;
/** A campus viewer who is also rostered on one Global event. */
export const rosteredCampusViewer = () => person('MNL', { viewer: ['20001'], rosteredViewer: [GLOBAL_KEY] });
