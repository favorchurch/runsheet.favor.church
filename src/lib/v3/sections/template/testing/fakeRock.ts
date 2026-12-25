/**
 * In-memory Rock for the "Sunday with sections" tests, behind a fetch so every request the script sends
 * is seen as it goes over the wire. Test-only. A request it does not model is an error. All data is made up.
 */
import type { CliDeps } from '../../../templates/cli';
import { TEMPLATE_ATTRIBUTE_LIST } from '../../../templates/model';

export const PREVIEW = 'https://rock-preview.favor.church/api';
export const PROD = 'https://rock.favor.church/api';
export const SOURCE_ID = 42;
export const OTHER_IDS = [43, 44];

const ITEM_ENTITY = 208;
const CHANNEL_ENTITY = 209;

export interface FakeChannel {
  Id: number;
  Name: string;
  ContentChannelTypeId: number;
  Guid: string;
  ForeignKey?: string;
  ChannelUrl?: string;
  Description?: string;
  values: Record<string, string>;
}

export interface FakeItem {
  Id: number;
  ContentChannelId: number;
  Title: string;
  Order: number;
  values: Record<string, string>;
}

export interface Sent {
  method: string;
  origin: string;
  path: string;
  params: Record<string, string>;
  body: any;
  token: string | undefined;
}

export interface ItemAttribute {
  Id: number;
  Key: string;
  DefaultValue?: string;
}

const ITEM_KEYS = ['ACTIVITYTITLE', 'DURATION', 'SECTION', 'SONGITEMID', 'SIBLINGKEY', 'DESCRIPTION', 'PLATFORM', 'LIGHTING'];

export type SourceSpec = [title: string, minutes: number, extra?: Record<string, string>];

const PERSON = '11111111-2222-4333-8444-555555555555';

/** The shape of the Sunday template, with Slow Songs and its song rows as given. */
export function sourceSpec(slowMinutes = 20, slowSongs = 2): SourceSpec[] {
  const song: SourceSpec = ['', 0];
  return [
    ['Runsheet Huddle', 10, { LIGHTING: '<p>House lights up</p>', SIBLINGKEY: 'abc' }],
    ['All-In Huddle', 15],
    ['All Teams Prep Doors Open', 5],
    ['Doors Open', 26],
    ['Pre-roll Starts', 4],
    ['Fast Songs', 15, { PLATFORM: PERSON, LIGHTING: '<p>Haze on</p>' }],
    ['', 0, { SONGITEMID: '77', DESCRIPTION: '<p>Click from the top</p>' }],
    ['', 0, { SONGITEMID: '0' }],
    ['MC1', 3, { DESCRIPTION: '<p>Welcome</p>' }],
    ['Slow Songs', slowMinutes],
    ...Array.from({ length: slowSongs }, () => song),
    ['MC2', 5],
    ['Just A Minute', 1],
    ['Sermon', 45],
    ['Ministry Time', 15],
    ['Wrap-up & Announcements', 2],
  ];
}

export class FakeRock {
  channels = new Map<number, FakeChannel>();
  items: FakeItem[] = [];
  itemAttributes: ItemAttribute[] = ITEM_KEYS.map((Key, i) => ({ Id: 8432 + i, Key }));
  templateAttributes = TEMPLATE_ATTRIBUTE_LIST.map((a, i) => ({ Id: 900 + i, Guid: a.guid, Key: a.key }));
  sent: Sent[] = [];
  /** 'FILE <path>' and '<METHOD> <path>' in the order they happened. */
  events: string[] = [];
  files = new Map<string, string>();
  output: string[] = [];
  /** Runs before a request is applied; throw to fail it without applying. */
  before: ((sent: Sent) => void) | null = null;
  /** Runs after a request is applied; throw to lose the answer. */
  after: ((sent: Sent) => void) | null = null;
  private nextId = 5000;
  private clock = 0;

  constructor(spec: SourceSpec[] = sourceSpec()) {
    this.addChannel(SOURCE_ID, 'MNL // Runsheet Master Template', {
      RunsheetTemplateType: 'sunday',
      RunsheetTemplateName: 'Sunday Service',
      RunsheetTemplateDefault: 'True',
    });
    this.addRows(SOURCE_ID, spec);
    this.addChannel(43, 'BNE // Runsheet Master Template', { RunsheetTemplateType: 'sunday', RunsheetTemplateDefault: 'True' });
    this.addRows(43, [['BNE row', 5]]);
    this.addChannel(44, 'MNL // December 20, 2026 // 9AM', {});
    this.addRows(44, [['Service row', 5]]);
  }

  addChannel(id: number, Name: string, values: Record<string, string>): FakeChannel {
    const channel = { Id: id, Name, ContentChannelTypeId: 13, Guid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, values };
    this.channels.set(id, channel);
    return channel;
  }

  addRows(channelId: number, spec: SourceSpec[]): void {
    spec.forEach(([title, minutes, extra], index) => {
      const stored = title ? `<p><strong>${title.replace(/&/g, '&amp;')}</strong></p>` : '';
      this.items.push({
        Id: this.nextId++,
        ContentChannelId: channelId,
        Title: title,
        Order: index + 1,
        values: { ...(stored ? { ACTIVITYTITLE: stored } : {}), DURATION: String(minutes), ...extra },
      });
    });
  }

  rows(channelId: number): FakeItem[] {
    return this.items.filter((item) => item.ContentChannelId === channelId).sort((a, b) => a.Order - b.Order);
  }

  /** The channel the script made, if any. */
  made(): FakeChannel | undefined {
    return [...this.channels.values()].find((c) => c.Name === 'MNL // Sunday with sections // Runsheet Master Template');
  }

  writes(): Sent[] {
    return this.sent.filter((sent) => sent.method !== 'GET');
  }

  /** Everything about the channels that were there before. */
  untouched(): string {
    return JSON.stringify([SOURCE_ID, ...OTHER_IDS].map((id) => [this.channels.get(id), this.rows(id)]));
  }

  deps(baseUrl: string = PREVIEW): CliDeps {
    return {
      env: { ROCK_API_URL: baseUrl, ROCK_API_KEY: 'test-key' },
      fetch: this.fetch,
      now: () => new Date(Date.UTC(2026, 11, 25, 0, 0, this.clock++)),
      log: (line) => this.output.push(line),
      writeFile: async (path, content) => {
        if (this.files.has(path)) throw new Error(`EEXIST ${path}`);
        this.events.push(`FILE ${path}`);
        this.files.set(path, content);
      },
      readFile: async (path) => {
        const content = this.files.get(path);
        if (content === undefined) throw new Error(`ENOENT ${path}`);
        return content;
      },
      defaultBackupDir: '/backups',
    };
  }

  fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const sent: Sent = {
      method: init?.method ?? 'GET',
      origin: url.origin,
      path: url.pathname.replace(/^\/api/, ''),
      params: Object.fromEntries(url.searchParams),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      token: (init?.headers as Record<string, string> | undefined)?.['Authorization-Token'],
    };
    this.sent.push(sent);
    this.events.push(`${sent.method} ${sent.path}`);
    try {
      this.before?.(sent);
      const result = this.apply(sent);
      this.after?.(sent);
      return new Response(result === null ? '' : JSON.stringify(result), { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return new Response(message, { status: message === 'not found' ? 404 : 500 });
    }
  };

  private channel(id: number): FakeChannel {
    const channel = this.channels.get(id);
    if (!channel) throw new Error('not found');
    return channel;
  }

  private wireChannel({ values, ...channel }: FakeChannel) {
    return { ...channel, AttributeValues: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { Value: v }])) };
  }

  private apply({ method, path, params, body }: Sent): unknown {
    const filter = params.$filter ?? '';
    const route = `${method} ${path.replace(/\/\d+$/, '/:id')}`;
    const id = Number(/\/(\d+)$/.exec(path)?.[1]);
    switch (route) {
      case 'GET /EntityTypes':
        return [{ Id: filter.includes("'Rock.Model.ContentChannelItem'") ? ITEM_ENTITY : CHANNEL_ENTITY }];
      case 'GET /Attributes':
        if (filter.includes("guid'")) return this.templateAttributes;
        if (
          filter ===
          `EntityTypeId eq ${ITEM_ENTITY} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '13'`
        ) {
          return this.itemAttributes;
        }
        break;
      case 'GET /ContentChannels': {
        const guid = /^Guid eq guid'([^']+)'$/.exec(filter)?.[1];
        const all = [...this.channels.values()];
        if (guid) return all.filter((c) => c.Guid === guid).map((c) => this.wireChannel(c));
        if (!filter.includes("substringof('Runsheet Master Template', Name)")) break;
        // Rock's SQL comparison ignores case.
        return all.filter((c) => c.Name.toLowerCase().includes('runsheet master template')).map((c) => this.wireChannel(c));
      }
      case 'GET /ContentChannels/:id':
        return this.wireChannel(this.channel(id));
      case 'POST /ContentChannels': {
        const made = this.addChannel(this.nextId++, body.Name, {});
        Object.assign(made, { Guid: body.Guid, ForeignKey: body.ForeignKey, ChannelUrl: body.ChannelUrl });
        return made.Id;
      }
      case 'POST /ContentChannels/AttributeValue/:id':
        this.channel(id).values[params.attributeKey] = params.attributeValue;
        return null;
      case 'DELETE /ContentChannels/:id':
        this.channel(id);
        if (this.rows(id).length) throw new Error('the channel still has rows');
        this.channels.delete(id);
        return null;
      case 'GET /ContentChannelItems': {
        const channelId = Number(/^ContentChannelId eq (\d+)$/.exec(filter)?.[1]);
        // As loadAttributes does: every field of the type, with its default where the row holds no value,
        // and whatever else the row holds (a field only its own channel has).
        const empty = Object.fromEntries(this.itemAttributes.map((a) => [a.Key, a.DefaultValue ?? '']));
        return this.rows(channelId).map(({ values, ...item }) => ({
          ...item,
          AttributeValues: Object.fromEntries(Object.entries({ ...empty, ...values }).map(([k, v]) => [k, { Value: v }])),
        }));
      }
      case 'POST /ContentChannelItems': {
        this.channel(body.ContentChannelId);
        const item = { Id: this.nextId++, ContentChannelId: body.ContentChannelId, Title: body.Title, Order: body.Order, values: {} };
        this.items.push(item);
        return item.Id;
      }
      case 'POST /AttributeValues': {
        const item = this.items.find((i) => i.Id === body.EntityId);
        const attribute = this.itemAttributes.find((a) => a.Id === body.AttributeId);
        if (!item || !attribute) throw new Error('no such row or field');
        item.values[attribute.Key] = body.Value;
        return this.nextId++;
      }
      case 'DELETE /ContentChannelItems/:id':
        if (!this.items.some((i) => i.Id === id)) throw new Error('not found');
        this.items = this.items.filter((i) => i.Id !== id);
        return null;
    }
    throw new Error(`FakeRock: unhandled ${method} ${path} ${filter}`);
  }
}
