/**
 * In-memory stand-in for the Rock REST endpoints the plan actions and rockBulkSaveRunsheetItems use,
 * so tests exercise the real edit gate, ownership check and write path against one consistent state.
 */

export interface FakeAttribute {
  Id: number;
  Key: string;
  Name: string;
  FieldTypeId: number;
}

interface FakeChannel {
  Id: number;
  Name: string;
  ContentChannelTypeId: number;
  ItemsManuallyOrdered: boolean;
}

interface FakeItem {
  Id: number;
  ContentChannelId: number;
  ContentChannelTypeId: number;
  Title: string;
  Order: number;
  ForeignKey?: string;
}

interface FakeAttributeValue {
  Id: number;
  AttributeId: number;
  EntityId: number;
  Value: string;
  PersistedTextValue?: string;
}

export const ATTRIBUTES: FakeAttribute[] = [
  { Id: 7001, Key: 'ACTIVITYTITLE', Name: 'Activity Title', FieldTypeId: 1 },
  { Id: 8432, Key: 'DURATION', Name: 'Duration', FieldTypeId: 1 },
  { Id: 7002, Key: 'SONGITEMID', Name: 'Song', FieldTypeId: 1 },
  { Id: 7003, Key: 'SIBLINGKEY', Name: 'Sibling key', FieldTypeId: 1 },
  { Id: 7626, Key: 'PLATFORM', Name: 'Anchor / Preacher', FieldTypeId: 18 },
  { Id: 10266, Key: 'DESCRIPTION', Name: 'Detail', FieldTypeId: 1 },
  { Id: 7619, Key: 'AUDIO', Name: 'Audio', FieldTypeId: 1 },
];

function notFound(): Error {
  return new Error('Rock API error: 404 Not Found');
}

class FakeRock {
  channels = new Map<number, FakeChannel>();
  items = new Map<number, FakeItem>();
  values: FakeAttributeValue[] = [];
  nextId = 1000;
  writes: Array<{ method: string; url: string; body?: unknown }> = [];
  /** Every GET url, to prove which reads a request made. */
  reads: string[] = [];

  reset() {
    this.reads = [];
    this.channels.clear();
    this.items.clear();
    this.values = [];
    this.nextId = 1000;
    this.writes = [];
  }

  addChannel(id: number, name: string) {
    this.channels.set(id, { Id: id, Name: name, ContentChannelTypeId: 13, ItemsManuallyOrdered: true });
  }

  addItem(channelId: number, id: number, order: number, values: Record<string, string>, title?: string) {
    this.items.set(id, {
      Id: id,
      ContentChannelId: channelId,
      ContentChannelTypeId: 13,
      Title: title ?? values.ACTIVITYTITLE ?? '',
      Order: order,
    });
    for (const [key, value] of Object.entries(values)) this.setValue(id, key, value);
  }

  setValue(itemId: number, key: string, value: string, persistedText?: string) {
    const attr = ATTRIBUTES.find((a) => a.Key === key)!;
    const existing = this.values.find((v) => v.EntityId === itemId && v.AttributeId === attr.Id);
    if (existing) {
      existing.Value = value;
      existing.PersistedTextValue = persistedText;
    } else {
      this.values.push({ Id: this.nextId++, AttributeId: attr.Id, EntityId: itemId, Value: value, PersistedTextValue: persistedText });
    }
  }

  value(itemId: number, key: string): string | undefined {
    const attr = ATTRIBUTES.find((a) => a.Key === key)!;
    return this.values.find((v) => v.EntityId === itemId && v.AttributeId === attr.Id)?.Value;
  }

  channelItems(channelId: number): FakeItem[] {
    return [...this.items.values()].filter((i) => i.ContentChannelId === channelId).sort((a, b) => a.Order - b.Order || a.Id - b.Id);
  }

  private view(item: FakeItem) {
    const AttributeValues: Record<string, { Value: string; PersistedTextValue?: string }> = {};
    for (const v of this.values.filter((value) => value.EntityId === item.Id)) {
      const attr = ATTRIBUTES.find((a) => a.Id === v.AttributeId)!;
      AttributeValues[attr.Key] = { Value: v.Value, PersistedTextValue: v.PersistedTextValue };
    }
    return { ...item, AttributeValues };
  }

  get = async (url: string, params?: Record<string, any>): Promise<any> => {
    this.reads.push(url);
    const channelMatch = /^\/ContentChannels\/(\d+)$/.exec(url);
    if (channelMatch) {
      const channel = this.channels.get(Number(channelMatch[1]));
      if (!channel) throw notFound();
      return { ...channel };
    }
    const itemMatch = /^\/ContentChannelItems\/(\d+)$/.exec(url);
    // The app's prod key has no grant on the by-id item read, so any use of it must fail here too.
    if (itemMatch) throw new Error('Rock API error: 401 Unauthorized');
    if (url === '/ContentChannelItems') {
      const filter = String(params?.$filter ?? '');
      const byChannel = /^ContentChannelId eq (\d+)$/.exec(filter);
      if (byChannel) return this.channelItems(Number(byChannel[1])).map((item) => this.view(item));
      const ids = [...filter.matchAll(/Id eq (\d+)/g)].map((m) => Number(m[1]));
      return ids.map((id) => this.items.get(id)).filter(Boolean).map((item) => this.view(item!));
    }
    if (url === '/Attributes') return ATTRIBUTES.map((a) => ({ ...a }));
    if (url === '/AttributeValues') {
      const filter = String(params?.$filter ?? '');
      const entity = Number(/EntityId eq (\d+)/.exec(filter)?.[1]);
      const attrIds = [...filter.matchAll(/AttributeId eq (\d+)/g)].map((m) => Number(m[1]));
      return this.values.filter((v) => v.EntityId === entity && attrIds.includes(v.AttributeId)).map((v) => ({ Id: v.Id, AttributeId: v.AttributeId, Value: v.Value }));
    }
    return [];
  };

  post = async (url: string, body?: any): Promise<any> => {
    this.writes.push({ method: 'POST', url, body });
    if (url === '/ContentChannelItems') {
      const id = this.nextId++;
      this.items.set(id, {
        Id: id,
        ContentChannelId: body.ContentChannelId,
        ContentChannelTypeId: body.ContentChannelTypeId,
        Title: body.Title,
        Order: body.Order,
        ...(body.ForeignKey ? { ForeignKey: body.ForeignKey } : {}),
      });
      return id;
    }
    if (url === '/AttributeValues') {
      this.values.push({ Id: this.nextId++, AttributeId: body.AttributeId, EntityId: body.EntityId, Value: body.Value });
      return this.nextId - 1;
    }
    return null;
  };

  patch = async (url: string, body?: any): Promise<any> => {
    this.writes.push({ method: 'PATCH', url, body });
    const itemMatch = /^\/ContentChannelItems\/(\d+)$/.exec(url);
    if (itemMatch) {
      const item = this.items.get(Number(itemMatch[1]));
      if (!item) throw notFound();
      Object.assign(item, body);
      return null;
    }
    const valueMatch = /^\/AttributeValues\/(\d+)$/.exec(url);
    if (valueMatch) {
      const value = this.values.find((v) => v.Id === Number(valueMatch[1]));
      if (!value) throw notFound();
      value.Value = body.Value;
      value.PersistedTextValue = undefined;
    }
    return null;
  };

  del = async (url: string): Promise<any> => {
    this.writes.push({ method: 'DELETE', url });
    const itemMatch = /^\/ContentChannelItems\/(\d+)$/.exec(url);
    if (itemMatch) {
      const id = Number(itemMatch[1]);
      this.items.delete(id);
      this.values = this.values.filter((v) => v.EntityId !== id);
    }
    return null;
  };

  /** Writes other than the self-healing ItemsManuallyOrdered patch. */
  dataWrites() {
    return this.writes.filter((w) => !(w.url.startsWith('/ContentChannels/') && w.method === 'PATCH'));
  }
}

export const fakeRock = new FakeRock();

/** Whether a fake GET is the plan actions' read of this one item. */
export function isItemRead(url: string, params: Record<string, any> | undefined, itemId: number): boolean {
  return url === '/ContentChannelItems' && params?.$filter === `Id eq ${itemId}`;
}

/** As rockFetch: a read that must be a list fails on any other answer. */
async function read(url: string, params?: Record<string, any>, _noCache?: boolean, options?: { mustBeList: true }): Promise<any> {
  const answer = await fakeRock.get(url, params);
  if (options?.mustBeList && !Array.isArray(answer)) throw new Error(`Rock API returned an invalid list for ${url}`);
  return answer;
}

export const rockFetchMock = {
  rockGet: read,
  rockGetPublic: read,
  rockPost: (url: string, body?: unknown) => fakeRock.post(url, body),
  rockPatch: (url: string, body?: unknown) => fakeRock.patch(url, body),
  rockDelete: (url: string) => fakeRock.del(url),
};

export const MNL_CHANNEL = 42;
export const BNE_CHANNEL = 77;

export function editorSession(campus: 'MNL' | 'BNE' = 'MNL') {
  return {
    personId: 505,
    personIds: [505],
    contact: { id: 505, fullName: 'Ada Editor' },
    rolesMap: { editor: ['7001'], viewer: ['7001'] },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: [campus] },
  } as any;
}

export function viewerSession() {
  return {
    personId: 606,
    personIds: [606],
    contact: { id: 606, fullName: 'Vic Viewer' },
    rolesMap: { viewer: ['7001'] },
    access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
  } as any;
}

/** Two runsheets: MNL (42) with three activities, BNE (77) with one. */
export function seedRunsheets() {
  fakeRock.reset();
  fakeRock.addChannel(MNL_CHANNEL, 'MNL Service // August 16, 2026 // 10AM');
  fakeRock.addChannel(BNE_CHANNEL, 'BNE Service // August 16, 2026 // 10AM');
  fakeRock.addItem(MNL_CHANNEL, 1, 1, { ACTIVITYTITLE: '<p>Welcome</p>', DURATION: '5', AUDIO: '<p>Mics on</p>', SIBLINGKEY: 'sib-1' }, 'Welcome');
  fakeRock.addItem(MNL_CHANNEL, 2, 2, { ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20', SONGITEMID: '555', PLATFORM: 'Jo Leader' }, 'Worship');
  fakeRock.addItem(MNL_CHANNEL, 3, 3, { ACTIVITYTITLE: '<p>Sermon</p>', DURATION: '35', DESCRIPTION: '<p>Series 3</p>' }, 'Sermon');
  fakeRock.addItem(BNE_CHANNEL, 50, 1, { ACTIVITYTITLE: '<p>BNE Welcome</p>', DURATION: '5', AUDIO: '<p>BNE secret</p>' }, 'BNE Welcome');
  fakeRock.nextId = 2000;
}

/** A fetch stand-in for the V3 store (PostgREST). */
export function makeStoreFetch(options: { failAppend?: boolean; changeLog?: unknown[] } = {}) {
  const appended: any[] = [];
  const fetchMock = async (rawUrl: unknown, init?: { method?: string; body?: unknown }) => {
    const url = String(rawUrl);
    const respond = (payload: unknown, status = 200) =>
      ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) }) as Response;

    if (url.includes('/rpc/')) {
      if (options.failAppend) return respond({ message: 'boom' }, 500);
      const body = JSON.parse(String(init?.body));
      appended.push(body);
      return respond(
        body.p_entries.map((entry: any, index: number) => ({
          id: appended.length * 100 + index,
          channel_id: body.p_channel_id,
          revision: appended.length,
          entry_index: index,
          actor_person_id: body.p_actor_person_id,
          actor_display_name: body.p_actor_display_name,
          changed_at: '2026-08-16T01:00:00.000Z',
          ...entry,
        })),
      );
    }
    if (url.includes('change_log')) {
      if (options.changeLog) return respond(options.changeLog);
      // What this fake has recorded, newest first, as PostgREST returns it.
      const rows = appended.flatMap((body, n) =>
        body.p_entries.map((entry: any, index: number) => ({
          id: (n + 1) * 100 + index,
          channel_id: body.p_channel_id,
          revision: n + 1,
          entry_index: index,
          actor_person_id: body.p_actor_person_id,
          actor_display_name: body.p_actor_display_name,
          changed_at: '2026-08-16T01:00:00.000Z',
          ...entry,
        })),
      );
      return respond(rows.reverse());
    }
    return respond([]);
  };
  return { fetchMock, appended };
}

const STORE_ENV_KEYS = ['RUNSHEET_V3_STORE_URL', 'RUNSHEET_V3_STORE_SERVICE_ROLE_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];

/** Points the V3 store at a fake PostgREST and returns what it received. */
export function configureStore(options?: Parameters<typeof makeStoreFetch>[0]) {
  process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
  process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
  process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';
  const store = makeStoreFetch(options);
  global.fetch = store.fetchMock as unknown as typeof fetch;
  return store;
}

export function unconfigureStore() {
  for (const key of STORE_ENV_KEYS) delete process.env[key];
}
