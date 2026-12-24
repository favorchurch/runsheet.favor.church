/** A made-up Rock for the chat tests: made-up services, people and notes, and a record of every request. */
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
