/** A made-up Rock for the chat tests: made-up services, people and notes, and a record of every request. */
import {
  emailOf,
  GROUPS,
  GROW_SCHEDULE,
  OCCURRENCES,
  PEOPLE,
  ROLE_NAMES,
  ROLES,
  SERVICE_SCHEDULE,
  SERVING_GROUPS,
  type MadeUpPerson,
} from './testPeople';
import { GROW_SCHEDULE_CATEGORY_ID } from '@/lib/growRunsheets';

export const SUNDAY = 'MNL Crowne // Dec 27, 2026 // 10AM';
export const BNE_SUNDAY = 'BNE Central // Dec 27, 2026 // 9AM';
export const KIDS = 'MNL Kids Crowne // Dec 27, 2026 // 10AM';
export const TEMPLATE = 'MNL // Runsheet Master Template';
export const NOW = new Date('2026-12-26T02:00:00Z');

export const CHANNELS = [
  { Id: 101, Name: SUNDAY },
  { Id: 102, Name: BNE_SUNDAY },
  { Id: 103, Name: KIDS },
  { Id: 104, Name: TEMPLATE },
  { Id: 105, Name: 'MNL Crowne // Dec 20, 2026 // 10AM' },
];

const attribute = (Id: number, Key: string, Name: string, FieldTypeId = 1) => ({ Id, Key, Name, FieldTypeId });
export const ATTRIBUTES = [
  attribute(1, 'ACTIVITYTITLE', 'Activity'),
  attribute(2, 'DESCRIPTION', 'Description'),
  attribute(3, 'LIGHTING', 'Lighting'),
  attribute(4, 'PREACHERNOTES', 'Preacher notes'),
  attribute(5, 'PLATFORM', 'Platform'),
  attribute(6, 'SONGKEYS', 'Song keys'),
];

const item = (Id: number, Order: number, title: string, minutes: string) => ({
  Id,
  Order,
  Title: title,
  AttributeValues: {
    ACTIVITYTITLE: { Value: title },
    DURATION: { Value: minutes },
    DESCRIPTION: { Value: 'PRIVATE description' },
    LIGHTING: { Value: 'PRIVATE lighting' },
    PREACHERNOTES: { Value: 'PRIVATE sermon' },
    PLATFORM: { Value: 'PRIVATE Person' },
  },
});
export const ITEMS = [
  item(11, 1, '<p>Call time</p>', '60'),
  item(12, 2, '<p>Worship &amp; prayer</p>', '20'),
  item(13, 3, '<p>Message</p>', '35.5'),
  item(14, 4, 'Roster: Worship leader', '0'),
];

/** The rows Rock gives for a read of groups by id (`Id eq 1 or Id eq 2`): every one exists and is active. */
export const groupsAsked = (filter: string) =>
  [...filter.matchAll(/\bId eq (\d+)/g)].map(([, id]) => ({ Id: Number(id), CampusId: 1, IsActive: true }));

export type RockRequest = { method: string; path: string; bearer: string | null; key: string | null };

/** `people` maps a bearer token to the Rock person it belongs to. */
export function fakeRock(people: Record<string, number>, items = () => ITEMS) {
  const requests: RockRequest[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchFake = async (input: unknown, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input), 'https://rock.example.test');
    const path = url.pathname.replace(/^\/api/, '');
    const headers = new Headers(init.headers);
    const bearer = /^Bearer (.+)$/.exec(headers.get('authorization') ?? '')?.[1] ?? null;
    requests.push({ method: init.method ?? 'GET', path, bearer, key: headers.get('authorization-token') });
    if (path === '/People/GetCurrentPerson') return bearer && people[bearer] ? json({ Id: people[bearer] }) : new Response(null, { status: 401 });
    if (path === '/ContentChannels') return json(CHANNELS);
    const one = /^\/ContentChannels\/(\d+)$/.exec(path);
    if (one) {
      const channel = CHANNELS.find(({ Id }) => Id === Number(one[1]));
      return channel ? json({ ...channel, ContentChannelTypeId: 13, Description: 'PRIVATE subtitle' }) : json({ Message: 'missing' }, 404);
    }
    if (path === '/Attributes') return json(ATTRIBUTES);
    if (path === '/ContentChannelItems') return json(items());
    return json([]);
  };
  return { fetchFake, requests };
}

export const token = (name: string, exp = Math.floor(NOW.getTime() / 1000) + 7 * 86_400): string =>
  [JSON.stringify({ alg: 'none' }), JSON.stringify({ sub: name, exp }), 'signature'].map((part) => Buffer.from(part).toString('base64url')).join('.');

/** The runsheets the role proof asks about: one of each kind an access rule tells apart. */
export const ROLE_RUNSHEETS = {
  'mnl-sunday': CHANNELS[0],
  'bne-sunday': CHANNELS[1],
  'mnl-kids': CHANNELS[2],
  'mnl-template': CHANNELS[3],
  'mnl-past-sunday': CHANNELS[4],
  'sel-sunday': { Id: 106, Name: 'SEL Hall // Dec 27, 2026 // 11AM' },
  'mnl-grow': { Id: 107, Name: 'MNL Grow Basics // Dec 22, 2026 // 7PM' },
  global: { Id: 108, Name: 'Global Prayer Night // Dec 27, 2026 // 6PM' },
};

/** An attendance's id is this and the person's alias id. */
export const ASSIGNED = 5000;
/** The Ushers, with one position at the Sunday service. */
export const ROSTERED_TEAM = 910;
export const POSITION = 7001;
/** Who comes up in a search by name: one person of Manila and one of Brisbane. */
export const SEARCHED = [
  { Id: 950, FirstName: 'Made-up', LastName: 'Found', PrimaryCampusId: 1 },
  { Id: 951, FirstName: 'Made-up', LastName: 'Found', PrimaryCampusId: 2 },
];
const SONG_CHANNEL = 18;
/** One song in use and one that is archived. */
export const SONGS = [
  { Id: 901, Title: 'Made-up Song', Content: '', Status: 2 },
  { Id: 902, Title: 'Made-up Old Song', Content: '', Status: 3 },
];
export const NOTE_NAME = 'Made-up sermon.pdf';
const NOTES = JSON.stringify([{ name: NOTE_NAME, path: 'BinaryFile/00000000-0000-4000-8000-000000000001' }]);

/**
 * The made-up Rock of the role proof: it answers for the people of `testPeople.ts`. Reads only. `broken` holds the paths
 * it fails on, `blank` those it answers with 200 and nothing at all, and `reads` every path it was asked for.
 */
export function roleRock(options: { items?: unknown[]; songs?: { Id: number }[] } = {}) {
  const broken = new Set<string>();
  const blank = new Set<string>();
  const reads: string[] = [];
  const removed = new Set<number>();
  const people: [string, MadeUpPerson][] = ROLES.map((role) => [emailOf(role), PEOPLE[role]]);
  const records = people.flatMap(([email, person]) =>
    person.notInRock
      ? []
      : [person.id, ...(person.secondId ? [person.secondId] : [])].map((Id) => ({
          Id,
          FirstName: 'Made-up',
          LastName: 'Person',
          Email: email,
          PrimaryCampusId: person.campusId,
          RecordStatusValueId: person.inactive ? 4 : 3,
        })),
  );
  const holderOf = (recordId: number) => people.map(([, person]) => person).find((one) => (one.secondId ?? one.id) === recordId);
  const serving = (aliasId: number) => people.map(([, person]) => person).find((one) => one.id * 10 === aliasId)?.serves;

  const rows = (path: string, filter: string): unknown[] | undefined => {
    const asked = (field: string) => [...filter.matchAll(new RegExp(`\\b${field} eq (\\d+)`, 'g'))].map((match) => Number(match[1]));
    switch (path) {
      case '/People': {
        // A search by name, of the campuses it names or of all.
        if (/startswith|substringof/.test(filter)) {
          return SEARCHED.filter((one) => !asked('PrimaryCampusId').length || asked('PrimaryCampusId').includes(one.PrimaryCampusId));
        }
        const email = /\bEmail eq '([^']*)'/.exec(filter)?.[1];
        const found = records.filter((one) => (email ? one.Email === email : asked('Id').includes(one.Id)));
        return filter.includes('RecordStatusValueId eq 3') ? found.filter((one) => one.RecordStatusValueId === 3) : found;
      }
      case '/GroupMembers': {
        if (asked('GroupId').length) {
          return people.flatMap(([, { id, teams = [] }]) =>
            teams.filter(([team]) => asked('GroupId').includes(team.Id)).map(([team, GroupRoleId]) => ({ Id: id * 100 + team.Id, PersonId: id, GroupId: team.Id, GroupRoleId })),
          );
        }
        const [recordId] = asked('PersonId');
        const teams = removed.has(recordId) ? [] : (holderOf(recordId)?.teams ?? []);
        return teams.map(([team, GroupRoleId]) => ({
          Id: recordId * 100 + team.Id,
          GroupId: team.Id,
          GroupTypeId: team.GroupTypeId,
          GroupRoleId,
          GroupMemberStatus: 1,
        }));
      }
      case '/Groups':
        return asked('GroupTypeId').length
          ? GROUPS.filter((one) => asked('GroupTypeId').includes(one.GroupTypeId))
          : [...SERVING_GROUPS, ...GROUPS].filter((one) => asked('Id').includes(one.Id));
      case '/ContentChannels':
        // Newest first, a page at a time: everything is on the first.
        return / Id lt /.test(filter) ? [] : Object.values(ROLE_RUNSHEETS);
      case '/Attributes':
        return ATTRIBUTES;
      case '/ContentChannelItems':
        return asked('ContentChannelId').includes(SONG_CHANNEL) ? (options.songs ?? SONGS).filter((one) => !asked('Id').length || asked('Id').includes(one.Id)) : options.items ?? ITEMS;
      case '/GroupLocations':
        return asked('GroupId').includes(ROSTERED_TEAM) ? [{ GroupId: ROSTERED_TEAM, LocationId: POSITION, Schedules: [SERVICE_SCHEDULE] }] : [];
      case '/People/Search':
      case '/AttributeValues':
      case '/GroupTypes':
      case '/PersonScheduleExclusions':
        return [];
      case '/GroupTypeRoles':
        return ROLE_NAMES;
      case '/PersonAlias':
        return [...asked('PersonId'), ...asked('Id').map((id) => id / 10)].map((id) => ({ Id: id * 10, PersonId: id }));
      case '/Attendances':
        return asked('PersonAliasId').flatMap((aliasId) => {
          const serves = serving(aliasId);
          return serves ? [
                {
                  Id: ASSIGNED + aliasId,
                  PersonAliasId: aliasId,
                  OccurrenceId: OCCURRENCES[serves].Id,
                  CampusId: 1,
                  StartDateTime: OCCURRENCES[serves].OccurrenceDate,
                  RequestedToAttend: true,
                  ScheduledToAttend: true,
                  RSVP: 3,
                },
              ]
            : [];
        });
      case '/AttendanceOccurrences':
        return Object.values(OCCURRENCES).filter((one) => asked('Id').includes(one.Id));
      case '/Categories':
        return [];
      case '/Schedules':
        // By category only the Grow courses have any: the made-up Rock has no Kids or Global schedules.
        return asked('CategoryId').length
          ? asked('CategoryId').includes(GROW_SCHEDULE_CATEGORY_ID)
            ? [GROW_SCHEDULE]
            : []
          : [SERVICE_SCHEDULE, GROW_SCHEDULE].filter((one) => asked('Id').includes(one.Id));
      default:
        return undefined;
    }
  };

  const fetchFake = async (input: unknown): Promise<Response> => {
    const url = new URL(String(input), 'https://rock.example.test');
    const path = url.pathname.replace(/^\/api/, '');
    reads.push(path);
    const withNotes = url.searchParams.get('loadAttributes') && path.startsWith('/ContentChannels/');
    if (broken.has(path) || (withNotes && broken.has('notes'))) return new Response('down', { status: 500 });
    if (blank.has(path) || (withNotes && blank.has('notes'))) return new Response('');
    const one = /^\/ContentChannels\/(\d+)$/.exec(path);
    const found = one
      ? Object.values(ROLE_RUNSHEETS).find(({ Id }) => Id === Number(one[1]))
      : rows(path, url.searchParams.get('$filter') ?? '');
    if (!found) return new Response('not in the made-up Rock', { status: 404 });
    return new Response(JSON.stringify(one ? { ...found, ContentChannelTypeId: 13, ...(withNotes ? { AttributeValues: { PreacherNotes: { Value: NOTES } } } : {}) } : found));
  };

  return { fetchFake, broken, blank, reads, takeRoleAway: (recordId: number) => void removed.add(recordId) };
}
