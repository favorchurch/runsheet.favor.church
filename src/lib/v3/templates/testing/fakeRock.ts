/**
 * In-memory stand-in for the slice of the Rock REST API the template store,
 * the migration scripts and the runsheet edit gate use. Test-only: nothing
 * in the app imports it. Unknown requests throw so a test never passes by
 * silently hitting an unmodelled endpoint.
 */
import type { RockParams, TemplateRock } from '../rock';

export const FAKE_CONTENT_CHANNEL_ENTITY_TYPE_ID = 208;
const FIELD_TYPES: Record<string, number> = {
  'Rock.Field.Types.TextFieldType': 1,
  'Rock.Field.Types.BooleanFieldType': 3,
};

export interface FakeChannel {
  Id: number;
  Name: string;
  Guid?: string;
  ContentChannelTypeId: number;
}

export interface FakeAttribute {
  Id: number;
  Guid: string;
  Key: string;
  EntityTypeId: number;
  EntityTypeQualifierColumn: string;
  EntityTypeQualifierValue: string;
}

export interface FakeRequest {
  method: string;
  path: string;
  params?: RockParams;
  body?: unknown;
}

function notFound(path: string): Error {
  return new Error(`Rock API error: 404 {"Message":"${path} not found"}`);
}

function quoted(filter: string, pattern: RegExp): string[] {
  return Array.from(filter.matchAll(pattern), (m) => m[1].replace(/''/g, "'"));
}

export class FakeRock {
  channels = new Map<number, FakeChannel>();
  items: Array<{ Id: number; ContentChannelId: number }> = [];
  attributes: FakeAttribute[] = [];
  /** attribute id -> channel id -> value */
  values = new Map<number, Map<number, string>>();
  requests: FakeRequest[] = [];
  /** Called before every request; throw from it to inject a failure. */
  beforeRequest: ((request: FakeRequest) => void) | null = null;
  /** When set, attribute value writes for these channel ids are accepted but dropped. */
  dropValueWritesFor = new Set<number>();
  /** Yields to the event loop before each request so concurrent callers interleave. */
  yieldBetweenRequests = false;
  private nextId = 5000;
  /** AttributeValue row id -> the attribute and channel it holds a value for. */
  private valueRows = new Map<number, { attributeId: number; channelId: number }>();
  private nextValueRowId = 90000;

  addChannel(name: string, id: number = this.nextId++, typeId = 13): number {
    this.channels.set(id, { Id: id, Name: name, ContentChannelTypeId: typeId });
    return id;
  }

  addItem(channelId: number): number {
    const id = this.nextId++;
    this.items.push({ Id: id, ContentChannelId: channelId });
    return id;
  }

  addAttribute(key: string, guid: string, qualifierValue = '13'): number {
    const id = this.nextId++;
    this.attributes.push({
      Id: id,
      Guid: guid,
      Key: key,
      EntityTypeId: FAKE_CONTENT_CHANNEL_ENTITY_TYPE_ID,
      EntityTypeQualifierColumn: 'ContentChannelTypeId',
      EntityTypeQualifierValue: qualifierValue,
    });
    return id;
  }

  private channelAttribute(key: string): FakeAttribute | undefined {
    return this.attributes.find(
      (a) =>
        a.Key === key &&
        a.EntityTypeId === FAKE_CONTENT_CHANNEL_ENTITY_TYPE_ID &&
        a.EntityTypeQualifierValue === '13',
    );
  }

  setValue(channelId: number, key: string, value: string): void {
    const attribute = this.channelAttribute(key);
    if (!attribute) throw new Error(`FakeRock: no attribute ${key}`);
    if (!this.values.has(attribute.Id)) this.values.set(attribute.Id, new Map());
    this.values.get(attribute.Id)!.set(channelId, value);
  }

  valueOf(channelId: number, key: string): string | null {
    const attribute = this.channelAttribute(key);
    const value = attribute ? this.values.get(attribute.Id)?.get(channelId) : undefined;
    return value ? value : null;
  }

  /** Stable row id for a value, issued on first read like Rock's AttributeValue ids. */
  private valueRowId(attributeId: number, channelId: number): number {
    for (const [id, row] of this.valueRows) {
      if (row.attributeId === attributeId && row.channelId === channelId) return id;
    }
    const id = this.nextValueRowId++;
    this.valueRows.set(id, { attributeId, channelId });
    return id;
  }

  writes(): FakeRequest[] {
    return this.requests.filter((r) => r.method !== 'GET');
  }

  /** Comparable state: channels, attributes and non-empty values. */
  state() {
    return {
      channels: [...this.channels.values()].map((c) => ({ ...c })).sort((a, b) => a.Id - b.Id),
      attributes: this.attributes.map((a) => ({ Key: a.Key, Guid: a.Guid })).sort((a, b) => a.Key.localeCompare(b.Key)),
      values: this.attributes
        .flatMap((a) =>
          [...(this.values.get(a.Id) || new Map<number, string>()).entries()]
            .filter(([, value]) => value !== '')
            .map(([channelId, value]) => ({ channelId, key: a.Key, value })),
        )
        .sort((a, b) => a.channelId - b.channelId || a.key.localeCompare(b.key)),
    };
  }

  private withAttributes(channel: FakeChannel) {
    const AttributeValues: Record<string, { Value: string }> = {};
    for (const attribute of this.attributes) {
      if (attribute.EntityTypeId !== FAKE_CONTENT_CHANNEL_ENTITY_TYPE_ID || attribute.EntityTypeQualifierValue !== '13') continue;
      AttributeValues[attribute.Key] = { Value: this.values.get(attribute.Id)?.get(channel.Id) ?? '' };
    }
    return { ...channel, ModifiedDateTime: '2026-12-01T10:00:00', AttributeValues };
  }

  async request(method: string, rawPath: string, params: RockParams = {}, body?: unknown): Promise<unknown> {
    const [path, query] = rawPath.split('?');
    const merged: RockParams = { ...Object.fromEntries(new URLSearchParams(query || '')), ...params };
    const request: FakeRequest = { method, path, params: merged, body };
    if (this.yieldBetweenRequests) await new Promise((resolve) => setTimeout(resolve, 0));
    this.requests.push(request);
    this.beforeRequest?.(request);
    const filter = String(merged.$filter || '');
    let m: RegExpMatchArray | null;

    if (method === 'GET' && path === '/EntityTypes') {
      return filter.includes("'Rock.Model.ContentChannel'") ? [{ Id: FAKE_CONTENT_CHANNEL_ENTITY_TYPE_ID }] : [];
    }
    if (method === 'GET' && path === '/FieldTypes') {
      const [cls] = quoted(filter, /Class eq '((?:[^']|'')*)'/g);
      return FIELD_TYPES[cls] ? [{ Id: FIELD_TYPES[cls] }] : [];
    }
    if (method === 'GET' && path === '/Attributes') {
      const guids = quoted(filter, /guid'([^']+)'/g).map((g) => g.toLowerCase());
      const keys = quoted(filter, /Key eq '((?:[^']|'')*)'/g);
      return this.attributes
        .filter((a) => guids.includes(a.Guid.toLowerCase()) || (keys.includes(a.Key) && a.EntityTypeQualifierValue === '13'))
        .map((a) => ({ Id: a.Id, Guid: a.Guid, Key: a.Key }));
    }
    if (method === 'POST' && path === '/Attributes') {
      const input = body as Partial<FakeAttribute>;
      return this.addAttribute(String(input.Key), String(input.Guid), String(input.EntityTypeQualifierValue));
    }
    if (method === 'DELETE' && (m = path.match(/^\/Attributes\/(\d+)$/))) {
      const id = Number(m[1]);
      if (!this.attributes.some((a) => a.Id === id)) throw notFound(path);
      this.attributes = this.attributes.filter((a) => a.Id !== id);
      this.values.delete(id);
      for (const [rowId, row] of this.valueRows) if (row.attributeId === id) this.valueRows.delete(rowId);
      return null;
    }
    if (method === 'GET' && path === '/AttributeValues') {
      const attributeId = Number(filter.match(/AttributeId eq (\d+)/)?.[1]);
      const entityId = filter.match(/EntityId eq (\d+)/)?.[1];
      const nonEmpty = filter.includes("Value ne ''");
      return [...(this.values.get(attributeId) || new Map<number, string>()).entries()]
        .filter(([channelId, value]) => (!nonEmpty || value !== '') && (entityId === undefined || channelId === Number(entityId)))
        .map(([channelId]) => ({ Id: this.valueRowId(attributeId, channelId), AttributeId: attributeId, EntityId: channelId }));
    }
    if (method === 'DELETE' && (m = path.match(/^\/AttributeValues\/(\d+)$/))) {
      const rowId = Number(m[1]);
      const row = this.valueRows.get(rowId);
      if (!row) throw notFound(path);
      this.values.get(row.attributeId)?.delete(row.channelId);
      this.valueRows.delete(rowId);
      return null;
    }
    if (method === 'GET' && path === '/ContentChannels') {
      let rows = [...this.channels.values()].sort((a, b) => a.Id - b.Id);
      const typeId = filter.match(/ContentChannelTypeId eq (\d+)/)?.[1];
      if (typeId) rows = rows.filter((c) => c.ContentChannelTypeId === Number(typeId));
      for (const needle of quoted(filter, /substringof\('((?:[^']|'')*)', ?Name\)/g)) {
        rows = rows.filter((c) => c.Name.toLowerCase().includes(needle.toLowerCase()));
      }
      for (const name of quoted(filter, /Name eq '((?:[^']|'')*)'/g)) {
        rows = rows.filter((c) => c.Name.toLowerCase() === name.toLowerCase());
      }
      if (merged.$top !== undefined) rows = rows.slice(0, Number(merged.$top));
      return rows.map((c) => this.withAttributes(c));
    }
    if (method === 'POST' && path === '/ContentChannels') {
      const input = body as { Name: string; ContentChannelTypeId: number };
      return this.addChannel(input.Name, undefined, input.ContentChannelTypeId);
    }
    if (method === 'POST' && (m = path.match(/^\/ContentChannels\/AttributeValue\/(\d+)$/))) {
      const channelId = Number(m[1]);
      if (!this.channels.has(channelId)) throw notFound(path);
      const key = String(merged.attributeKey);
      if (!this.channelAttribute(key)) throw new Error(`Rock API error: 400 attribute ${key} does not exist`);
      // Rock rejects an empty or missing value here; clearing goes through DELETE /AttributeValues/{id}.
      if (merged.attributeValue === undefined || merged.attributeValue === '') {
        throw new Error('Rock API error: 400 attributeValue.String: A value is required but was not present in the request.');
      }
      if (!this.dropValueWritesFor.has(channelId)) this.setValue(channelId, key, String(merged.attributeValue));
      return null;
    }
    if ((m = path.match(/^\/ContentChannels\/(\d+)$/))) {
      const id = Number(m[1]);
      const channel = this.channels.get(id);
      if (!channel) throw notFound(path);
      if (method === 'GET') return this.withAttributes(channel);
      if (method === 'PATCH') {
        Object.assign(channel, body as Partial<FakeChannel>);
        return null;
      }
      if (method === 'DELETE') {
        this.channels.delete(id);
        for (const perChannel of this.values.values()) perChannel.delete(id);
        return null;
      }
    }
    if (method === 'GET' && path === '/ContentChannelItems') {
      const channelId = Number(filter.match(/ContentChannelId eq (\d+)/)?.[1]);
      return this.items.filter((i) => i.ContentChannelId === channelId).map((i) => ({ Id: i.Id }));
    }
    if (method === 'DELETE' && (m = path.match(/^\/ContentChannelItems\/(\d+)$/))) {
      const id = Number(m[1]);
      if (!this.items.some((i) => i.Id === id)) throw notFound(path);
      this.items = this.items.filter((i) => i.Id !== id);
      return null;
    }
    if (method === 'GET' && path === '/Schedules') return [];
    throw new Error(`FakeRock: unhandled ${method} ${rawPath}`);
  }

  client(): TemplateRock {
    return {
      get: (path, params) => this.request('GET', path, params),
      post: (path, body, params) => this.request('POST', path, params, body),
      patch: (path, body) => this.request('PATCH', path, undefined, body),
      delete: (path) => this.request('DELETE', path),
    };
  }

  /** A fetch for the CLI client; `base` is the API root the CLI was given. */
  fetchFor(base: string) {
    return async (input: string, init?: RequestInit): Promise<Response> => {
      const url = new URL(input);
      const path = url.pathname.slice(new URL(base).pathname.replace(/\/+$/, '').length);
      const params = Object.fromEntries(url.searchParams.entries());
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      try {
        const result = await this.request(init?.method || 'GET', path, params, body);
        const text = result === null || result === undefined ? '' : JSON.stringify(result);
        return { ok: true, status: 200, text: async () => text } as Response;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const status = Number(message.match(/^Rock API error: (\d+)/)?.[1] || 500);
        return { ok: false, status, text: async () => message } as Response;
      }
    };
  }

  /** Implementations for jest mocks of '@/server-actions/internal/rockFetch'. */
  rockFetchMocks() {
    return {
      rockGet: (url: string, params?: RockParams) => this.request('GET', url, params),
      rockPost: (url: string, body?: unknown, params?: RockParams) => this.request('POST', url, params, body),
      rockPatch: (url: string, body?: unknown) => this.request('PATCH', url, undefined, body),
      rockDelete: async (url: string, params?: RockParams, ignoreStatuses?: number[]) => {
        try {
          return await this.request('DELETE', url, params);
        } catch (error) {
          if (ignoreStatuses?.includes(404) && error instanceof Error && error.message.startsWith('Rock API error: 404')) return null;
          throw error;
        }
      },
    };
  }
}
