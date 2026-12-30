/**
 * An in-memory Rock for the section-heading tests (runsheet 255): channels, items, item and channel
 * attribute values, with every request recorded. All data is made up.
 */

export interface SeedRow {
  title: string;
  minutes: number;
  section?: string;
}

/** A runsheet with a section of each kind, one of them holding a value this app does not know. */
export const SEED: SeedRow[] = [
  { title: 'Countdown', minutes: 10 },
  { title: 'Fast Songs', minutes: 0, section: 'end:75' },
  { title: 'Angels Medley', minutes: 5 },
  { title: 'The Joy', minutes: 10 },
  { title: 'Slow Songs', minutes: 0, section: 'length:20' },
  { title: 'Slow one', minutes: 12 },
  { title: 'Extras', minutes: 0, section: 'someday' },
  { title: 'Message', minutes: 35 },
];

/** What every copy of SEED must still hold: each row's name and its stored SECTION value. */
export const OUTLINE: Array<[string, string | null]> = SEED.map((row) => [row.title, row.section ?? null]);

export const ITEM_ATTRIBUTES = [
  { Id: 7001, Key: 'ACTIVITYTITLE', Name: 'Activity Title', FieldTypeId: 1 },
  { Id: 8432, Key: 'DURATION', Name: 'Duration', FieldTypeId: 1 },
  { Id: 7002, Key: 'SONGITEMID', Name: 'Song', FieldTypeId: 1 },
  { Id: 7003, Key: 'SIBLINGKEY', Name: 'Sibling key', FieldTypeId: 1 },
  { Id: 7626, Key: 'PLATFORM', Name: 'Anchor / Preacher', FieldTypeId: 18 },
  { Id: 7619, Key: 'AUDIO', Name: 'Audio', FieldTypeId: 1 },
];
export const SECTION_ATTRIBUTE = { Id: 7050, Key: 'SECTION', Name: 'Section', FieldTypeId: 1 };

interface Channel {
  Id: number;
  Name: string;
  ContentChannelTypeId: number;
  ItemsManuallyOrdered: boolean;
  AttributeValues: Record<string, { Value: string }>;
  [key: string]: unknown;
}

interface Item {
  Id: number;
  ContentChannelId: number;
  ContentChannelTypeId: number;
  Title: string;
  Order: number;
  ForeignKey?: string;
}

interface Value {
  Id: number;
  AttributeId: number;
  EntityId: number;
  Value: string;
}

const unquote = (text: string) => text.replace(/''/g, "'");

class Rock {
  channels = new Map<number, Channel>();
  items = new Map<number, Item>();
  values: Value[] = [];
  attributes = [...ITEM_ATTRIBUTES, SECTION_ATTRIBUTE];
  channelAttributes: Array<Record<string, unknown>> = [];
  categories: unknown[] = [];
  schedules: unknown[] = [];
  requests: Array<{ method: string; url: string; body?: any }> = [];
  private nextId = 5000;

  reset({ sectionField = true }: { sectionField?: boolean } = {}) {
    this.channels.clear();
    this.items.clear();
    this.values = [];
    this.attributes = sectionField ? [...ITEM_ATTRIBUTES, SECTION_ATTRIBUTE] : [...ITEM_ATTRIBUTES];
    this.channelAttributes = [];
    this.categories = [];
    this.schedules = [];
    this.requests = [];
    this.nextId = 5000;
  }

  addChannel(id: number, name: string, extra: Record<string, unknown> = {}) {
    this.channels.set(id, { Id: id, Name: name, ContentChannelTypeId: 13, ItemsManuallyOrdered: true, AttributeValues: {}, ...extra });
  }

  /** Items get ids channel*100 + position. */
  seed(channelId: number, name: string, rows: readonly SeedRow[] = SEED, extra: Record<string, unknown> = {}) {
    this.addChannel(channelId, name, extra);
    rows.forEach((row, index) => {
      const id = channelId * 100 + index + 1;
      this.items.set(id, { Id: id, ContentChannelId: channelId, ContentChannelTypeId: 13, Title: row.title, Order: index + 1 });
      this.set(id, 'ACTIVITYTITLE', row.title);
      this.set(id, 'DURATION', String(row.minutes));
      if (row.section !== undefined) this.set(id, 'SECTION', row.section);
    });
  }

  set(itemId: number, key: string, value: string) {
    const attribute = this.attributes.find((a) => a.Key === key);
    if (!attribute) return;
    const existing = this.values.find((v) => v.EntityId === itemId && v.AttributeId === attribute.Id);
    if (existing) existing.Value = value;
    else this.values.push({ Id: this.nextId++, AttributeId: attribute.Id, EntityId: itemId, Value: value });
  }

  value(itemId: number, key: string): string | undefined {
    const attribute = key === 'SECTION' ? SECTION_ATTRIBUTE : this.attributes.find((a) => a.Key === key)!;
    return this.values.find((v) => v.EntityId === itemId && v.AttributeId === attribute.Id)?.Value;
  }

  rows(channelId: number): Item[] {
    return [...this.items.values()].filter((i) => i.ContentChannelId === channelId).sort((a, b) => a.Order - b.Order || a.Id - b.Id);
  }

  /** Name and stored SECTION value of each row, in runsheet order. */
  outline(channelId: number): Array<[string, string | null]> {
    return this.rows(channelId).map((row) => [row.Title, this.value(row.Id, 'SECTION') || null]);
  }

  /** The newest channel whose name holds this text. */
  channelNamed(text: string): number {
    const found = [...this.channels.values()].filter((c) => c.Name.includes(text)).sort((a, b) => b.Id - a.Id)[0];
    if (!found) throw new Error(`No channel named ${text}: ${[...this.channels.values()].map((c) => c.Name).join(', ')}`);
    return found.Id;
  }

  private view(item: Item) {
    const AttributeValues: Record<string, { Value: string }> = {};
    for (const v of this.values.filter((value) => value.EntityId === item.Id)) {
      const attribute = this.attributes.find((a) => a.Id === v.AttributeId);
      if (attribute) AttributeValues[attribute.Key] = { Value: v.Value };
    }
    return { ...item, AttributeValues };
  }

  get = async (url: string, params: Record<string, any> = {}): Promise<any> => {
    this.requests.push({ method: 'GET', url });
    const filter = String(params.$filter ?? '');
    const channel = /^\/ContentChannels\/(\d+)$/.exec(url);
    if (channel) {
      const found = this.channels.get(Number(channel[1]));
      if (!found) throw new Error('Rock API error: 404 Not Found');
      return { ...found };
    }
    if (url === '/ContentChannels') {
      const name = /Name eq '((?:[^']|'')*)'/.exec(filter)?.[1];
      const part = /substringof\('((?:[^']|'')*)', Name\)/.exec(filter)?.[1];
      const guid = /Guid eq guid'([^']+)'/.exec(filter)?.[1];
      return [...this.channels.values()]
        .filter((c) => name === undefined || c.Name === unquote(name))
        .filter((c) => part === undefined || c.Name.includes(unquote(part)))
        .filter((c) => guid === undefined || c.Guid === guid)
        .map((c) => ({ ...c }));
    }
    if (url === '/ContentChannelItems') {
      const byChannel = /^ContentChannelId eq (\d+)$/.exec(filter);
      if (byChannel) return this.rows(Number(byChannel[1])).map((item) => this.view(item));
      return [...filter.matchAll(/Id eq (\d+)/g)].flatMap((m) => {
        const item = this.items.get(Number(m[1]));
        return item ? [this.view(item)] : [];
      });
    }
    if (url === '/Attributes') {
      return (filter.includes('EntityTypeId eq 208') ? this.attributes : this.channelAttributes).map((a) => ({ ...a }));
    }
    if (url === '/AttributeValues') {
      const entity = Number(/EntityId eq (\d+)/.exec(filter)?.[1]);
      const ids = [...filter.matchAll(/AttributeId eq (\d+)/g)].map((m) => Number(m[1]));
      return this.values.filter((v) => v.EntityId === entity && ids.includes(v.AttributeId)).map((v) => ({ Id: v.Id, AttributeId: v.AttributeId }));
    }
    if (url === '/EntityTypes') return [{ Id: 209 }];
    if (url === '/FieldTypes') return [{ Id: 1 }];
    if (url === '/Categories') return this.categories;
    if (url === '/Schedules') return this.schedules;
    return [];
  };

  post = async (url: string, body?: any, params?: Record<string, any>): Promise<any> => {
    this.requests.push({ method: 'POST', url, body });
    if (url === '/ContentChannels') {
      const id = this.nextId++;
      this.addChannel(id, body.Name, body);
      return id;
    }
    const attributeValue = /^\/ContentChannels\/AttributeValue\/(\d+)$/.exec(url);
    if (attributeValue) {
      this.channels.get(Number(attributeValue[1]))!.AttributeValues[params!.attributeKey] = { Value: params!.attributeValue };
      return null;
    }
    if (url === '/Attributes') {
      this.channelAttributes.push({ Id: this.nextId++, ...body });
      return null;
    }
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
      const id = this.nextId++;
      this.values.push({ Id: id, AttributeId: body.AttributeId, EntityId: body.EntityId, Value: body.Value });
      return id;
    }
    return null;
  };

  patch = async (url: string, body?: any): Promise<any> => {
    this.requests.push({ method: 'PATCH', url, body });
    const item = /^\/ContentChannelItems\/(\d+)$/.exec(url);
    if (item) Object.assign(this.items.get(Number(item[1]))!, body);
    const channel = /^\/ContentChannels\/(\d+)$/.exec(url);
    if (channel) Object.assign(this.channels.get(Number(channel[1]))!, body);
    const value = /^\/AttributeValues\/(\d+)$/.exec(url);
    if (value) this.values.find((v) => v.Id === Number(value[1]))!.Value = body.Value;
    return null;
  };

  delete = async (url: string): Promise<any> => {
    this.requests.push({ method: 'DELETE', url });
    const item = /^\/ContentChannelItems\/(\d+)$/.exec(url);
    if (item) {
      this.items.delete(Number(item[1]));
      this.values = this.values.filter((v) => v.EntityId !== Number(item[1]));
    }
    const channel = /^\/ContentChannels\/(\d+)$/.exec(url);
    if (channel) this.channels.delete(Number(channel[1]));
    return null;
  };

  writes() {
    return this.requests.filter((r) => r.method !== 'GET');
  }
}

export const rock = new Rock();

export const rockFetchMock = {
  rockGet: (url: string, params?: Record<string, any>) => rock.get(url, params),
  rockGetPublic: (url: string, params?: Record<string, any>) => rock.get(url, params),
  rockPost: (url: string, body?: unknown, params?: Record<string, any>) => rock.post(url, body, params),
  rockPatch: (url: string, body?: unknown) => rock.patch(url, body),
  rockDelete: (url: string) => rock.delete(url),
};

/** A made-up person who may edit MNL, Grow and Global runsheets. */
export function editor() {
  return {
    personId: 505,
    personIds: [505],
    contact: { id: 505, fullName: 'Ada Editor' },
    rolesMap: { editor: ['7001'], viewer: ['7001'], growEditor: ['19108'] },
    access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
  } as any;
}
