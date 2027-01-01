/** The SONGKEYS field script against a fake Rock (runsheet 251). No request leaves the process. */
import { describe, expect, it } from '@jest/globals';
import type { CliDeps } from '../../templates/cli';
import { SONG_KEYS_ATTRIBUTE_GUID, runSongKeysFieldCli } from './cli';

const PREVIEW = 'https://rock-preview.favor.church/api';
const PROD = 'https://rock.favor.church/api';

const DURATION = {
  Id: 8432, Guid: 'aaaaaaaa-0000-4000-8000-000000000001', Key: 'DURATION', Name: 'Duration', FieldTypeId: 1,
  EntityTypeId: 208, EntityTypeQualifierColumn: 'ContentChannelTypeId', EntityTypeQualifierValue: '13', Order: 1,
};

const CREATED = {
  Guid: 'b7a1d3c6-52f4-4c8e-9a0d-6f2e81c4b95a', Key: 'SONGKEYS', Name: 'Song keys', FieldTypeId: 1, EntityTypeId: 208,
  EntityTypeQualifierColumn: 'ContentChannelTypeId', EntityTypeQualifierValue: '13', Order: 102,
  IsGridColumn: false, IsMultiValue: false, IsRequired: false,
};

interface FakeValue {
  AttributeId: number;
  Value: string;
  EntityId?: number | null;
}

function fake(options: { attributes?: any[]; values?: FakeValue[]; items?: number[]; baseUrl?: string } = {}) {
  const attributes: any[] = [DURATION, ...(options.attributes ?? [])];
  const values = options.values ?? [];
  const channels: Record<number, unknown> = {
    42: { Id: 42, ContentChannelTypeId: 13 },
    43: { Id: 43, ContentChannelTypeId: 5 },
  };
  const events: string[] = [];
  const files = new Map<string, string>();
  const output: string[] = [];
  const state = {
    attributes, events, files, output,
    post: (body: any) => { attributes.push({ Id: 9100, ...body }); },
    remove: (path: string) => { attributes.splice(attributes.findIndex((a) => path === `/Attributes/${a.Id}`), 1); },
  };

  const fetch = async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    const filter = searchParams.get('$filter') ?? '';
    events.push(`${method} ${path}`);
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (method === 'POST' && path === '/Attributes') {
      state.post(JSON.parse(String(init!.body)));
      return reply(9100, 201);
    }
    if (method === 'DELETE') {
      state.remove(path);
      return new Response(null, { status: 204 });
    }
    if (path === '/EntityTypes') return reply([{ Id: 208 }]);
    if (path === '/FieldTypes') return reply([{ Id: 1 }]);
    if (path.startsWith('/ContentChannels/')) return reply(channels[Number(path.split('/')[2])] ?? null);
    if (path === '/AttributeValues') {
      const id = Number(/AttributeId eq (\d+)/.exec(filter)?.[1]);
      return reply(values.filter((v) => v.AttributeId === id && v.Value !== ''));
    }
    if (path === '/ContentChannelItems') {
      const ids = Array.from(filter.matchAll(/Id eq (\d+)/g), (match) => Number(match[1]));
      return reply((options.items ?? []).filter((item) => ids.includes(item)).map((Id) => ({ Id })));
    }
    const guid = /Guid eq guid'([^']+)'/.exec(filter)?.[1];
    if (guid) return reply(attributes.filter((a) => a.Guid === guid));
    const key = /Key eq '([^']+)'/.exec(filter)?.[1];
    // Rock's SQL comparison ignores case.
    if (key) return reply(attributes.filter((a) => a.Key.toUpperCase() === key.toUpperCase()));
    return reply(attributes.filter((a) => a.EntityTypeQualifierColumn === 'ContentChannelTypeId' && a.EntityTypeQualifierValue === '13'));
  };

  const deps: CliDeps = {
    env: { ROCK_API_URL: options.baseUrl ?? PREVIEW, ROCK_API_KEY: 'test-key' },
    fetch,
    now: () => new Date('2026-12-25T00:00:00Z'),
    log: (line) => output.push(line),
    writeFile: async (path, content) => {
      events.push('FILE');
      files.set(path, content);
    },
    readFile: async () => '',
    defaultBackupDir: '/backups',
  };
  return { ...state, state, deps, run: (...argv: string[]) => runSongKeysFieldCli(argv, deps) };
}

const writes = (events: string[]) => events.filter((e) => !e.startsWith('GET') && e !== 'FILE');
const existing = { Id: 9100, ...CREATED };

describe('the environment guard', () => {
  it.each([
    [[], PREVIEW],
    [['--env', 'prod'], PREVIEW],
    [['--env', 'preview'], PROD],
    [['--env', 'preview', '--force'], PREVIEW],
  ])('refuses %j against %s before any request', async (argv, baseUrl) => {
    const rock = fake({ baseUrl });
    expect(await rock.run(...argv)).toBe(2);
    expect(rock.events).toEqual([]);
  });
});

describe('creating the field', () => {
  it('writes nothing in a dry run', async () => {
    const rock = fake();
    expect(await rock.run('--env', 'preview')).toBe(0);
    expect(writes(rock.events)).toEqual([]);
    expect(rock.files.size).toBe(0);
    expect(rock.output.join('\n')).toContain('"Order": 102');
  });

  it('saves the field list, creates exactly this field and reads it back', async () => {
    const rock = fake();
    let sent: unknown;
    rock.state.post = (body) => {
      sent = body;
      rock.attributes.push({ Id: 9100, ...body });
    };
    expect(await rock.run('--env', 'preview', '--apply')).toBe(0);
    expect(sent).toEqual(CREATED);
    expect(SONG_KEYS_ATTRIBUTE_GUID).toBe(CREATED.Guid);
    expect(writes(rock.events)).toEqual(['POST /Attributes']);
    const post = rock.events.indexOf('POST /Attributes');
    expect(rock.events.indexOf('FILE')).toBeGreaterThan(-1);
    expect(rock.events.indexOf('FILE')).toBeLessThan(post);
    expect(rock.events.slice(post + 1)).toContain('GET /Attributes');
    // The file holds the list as it was before the write.
    expect(JSON.parse([...rock.files.values()][0]).fields).toEqual([DURATION]);
  });

  it('creates it in production only with --env prod and --apply', async () => {
    const rock = fake({ baseUrl: PROD });
    expect(await rock.run('--env', 'prod')).toBe(0);
    expect(writes(rock.events)).toEqual([]);
    expect(await rock.run('--env', 'prod', '--apply')).toBe(0);
    expect(writes(rock.events)).toEqual(['POST /Attributes']);
  });

  it('does nothing when the field is already there', async () => {
    const rock = fake({ attributes: [existing] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(0);
    expect(writes(rock.events)).toEqual([]);
  });

  it.each([
    ['on the runsheet type', { EntityTypeQualifierColumn: 'ContentChannelTypeId', EntityTypeQualifierValue: '13' }],
    ['on one runsheet', { EntityTypeQualifierColumn: 'ContentChannelId', EntityTypeQualifierValue: '42' }],
  ])('refuses while another SONGKEYS field is %s', async (_where, qualifier) => {
    const rock = fake({ attributes: [{ ...existing, ...qualifier, Id: 7, Guid: 'bbbbbbbb-0000-4000-8000-000000000002' }] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(2);
    expect(writes(rock.events)).toEqual([]);
  });

  it('ignores a SONGKEYS field of a channel that is not a runsheet', async () => {
    const other = { ...existing, Id: 7, Guid: 'bbbbbbbb-0000-4000-8000-000000000002', EntityTypeQualifierColumn: 'ContentChannelId', EntityTypeQualifierValue: '43' };
    const rock = fake({ attributes: [other] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(0);
    expect(writes(rock.events)).toEqual(['POST /Attributes']);
  });

  it('refuses while a field keyed SongKeys, in other case, is on the runsheet type', async () => {
    const rock = fake({ attributes: [{ ...existing, Id: 7, Key: 'SongKeys', Guid: 'bbbbbbbb-0000-4000-8000-000000000002' }] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(2);
    expect(writes(rock.events)).toEqual([]);
  });

  it.each([{ Order: 5 }, { FieldTypeId: 3 }])('fails without writing when the field exists but differs: %j', async (change) => {
    const rock = fake({ attributes: [{ ...existing, ...change }] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(1);
    expect(writes(rock.events)).toEqual([]);
  });

  it('fails when another field is gone from the type after the write', async () => {
    const rock = fake();
    rock.state.post = (body) => rock.attributes.splice(0, 1, { Id: 9100, ...body });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(1);
    expect(rock.output.join('\n')).toContain('fields gone from the type: 8432');
  });

  it('refuses when its Guid belongs to another field', async () => {
    const rock = fake({ attributes: [{ ...existing, Key: 'OTHER' }] });
    expect(await rock.run('--env', 'preview', '--apply')).toBe(2);
    expect(writes(rock.events)).toEqual([]);
  });

  it('fails when the read-back differs or the field is missing', async () => {
    const wrong = fake();
    wrong.state.post = (body) => wrong.attributes.push({ Id: 9100, ...body, Order: 0 });
    expect(await wrong.run('--env', 'preview', '--apply')).toBe(1);
    expect(wrong.output.join('\n')).toContain('Order is 0, expected 102');

    const lost = fake();
    lost.state.post = () => {};
    expect(await lost.run('--env', 'preview', '--apply')).toBe(1);
  });
});

describe('--remove', () => {
  it('refuses while any value exists, dry run or not', async () => {
    const rock = fake({ attributes: [existing], values: [{ AttributeId: 9100, Value: 'Bb-B' }] });
    expect(await rock.run('--env', 'preview', '--remove')).toBe(2);
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(2);
    expect(writes(rock.events)).toEqual([]);
    expect(rock.attributes).toContain(existing);
  });

  // One case for each setting the script checks.
  it.each([
    [{ Key: 'OTHER' }, 'Key is "OTHER", expected "SONGKEYS"'],
    [{ Name: 'Part' }, 'Name is "Part", expected "Song keys"'],
    [{ FieldTypeId: 3 }, 'FieldTypeId is 3, expected 1'],
    [{ EntityTypeId: 9 }, 'EntityTypeId is 9, expected 208'],
    [{ EntityTypeQualifierColumn: 'ContentChannelId' }, 'EntityTypeQualifierColumn is "ContentChannelId", expected "ContentChannelTypeId"'],
    [{ EntityTypeQualifierValue: '5' }, 'EntityTypeQualifierValue is "5", expected "13"'],
    [{ Order: 5 }, 'Order is 5, expected 102'],
    [{ IsGridColumn: true }, 'IsGridColumn is true, expected false'],
    [{ IsMultiValue: true }, 'IsMultiValue is true, expected false'],
    [{ IsRequired: true }, 'IsRequired is true, expected false'],
  ])('refuses, before any write, when a setting differs: %j', async (change, named) => {
    for (const argv of [[], ['--apply']]) {
      const rock = fake({ attributes: [{ ...existing, ...change }] });
      expect(await rock.run('--env', 'preview', '--remove', ...argv)).toBe(2);
      expect(rock.output.join('\n')).toContain(named);
      expect(writes(rock.events)).toEqual([]);
      expect(rock.files.size).toBe(0);
    }
  });

  const held = (entityIds: number[]) => entityIds.map((EntityId) => ({ AttributeId: 9100, Value: 'E', EntityId }));

  it.each([
    ['both', [500, 501, 900], [500, 501], '2 on activities that exist, 1 on deleted activities'],
    ['only existing rows', [500], [500], '1 on activities that exist, 0 on deleted activities'],
    ['only deleted rows', [900, 901], [], '0 on activities that exist, 2 on deleted activities'],
  ])('counts values of existing and deleted rows apart and refuses on %s', async (_case, entities, items, counted) => {
    const rock = fake({ attributes: [existing], values: held(entities), items });
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(2);
    expect(rock.output.join('\n')).toContain(counted);
    // Advice is about rows that exist only: a deleted one cannot be changed or cleared by hand.
    const advice = items.length ? ' Clear the keys on the activities that still exist first.' : '';
    expect(rock.output.at(-1)).toBe(`Refused: attribute 9100 still holds SONGKEYS values: ${counted}.${advice}`);
    expect(writes(rock.events)).toEqual([]);
  });

  it('counts a value that names no activity apart, not as a deleted one', async () => {
    const nameless = [{}, { EntityId: 0 }, { EntityId: null }].map((entity) => ({ AttributeId: 9100, Value: 'E', ...entity }));
    const rock = fake({ attributes: [existing], values: [...nameless, ...held([900])] });
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(2);
    expect(rock.output.at(-1)).toBe(
      'Refused: attribute 9100 still holds SONGKEYS values: 0 on activities that exist, 1 on deleted activities, 3 with no usable activity id.',
    );
    expect(writes(rock.events)).toEqual([]);
  });

  it('counts again before the delete, and keeps the field when a value was saved in between', async () => {
    const values: FakeValue[] = [];
    const rock = fake({ attributes: [existing], values, items: [500] });
    const writeBackup = rock.deps.writeFile;
    // A key is saved after the first count, while the field list is being written.
    rock.deps.writeFile = async (path, content) => {
      await writeBackup(path, content);
      values.push(...held([500]));
    };
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(2);
    expect(rock.output.at(-1)).toContain('1 on activities that exist, 0 on deleted activities.');
    expect(writes(rock.events)).toEqual([]);
    expect(rock.attributes).toContain(existing);
    expect(rock.events.lastIndexOf('GET /AttributeValues')).toBeGreaterThan(rock.events.indexOf('FILE'));
  });

  it('counts past one read of rows', async () => {
    const entities = Array.from({ length: 25 }, (_, index) => 500 + index);
    const rock = fake({ attributes: [existing], values: held(entities), items: entities.slice(2) });
    expect(await rock.run('--env', 'preview', '--remove')).toBe(2);
    expect(rock.output.join('\n')).toContain('23 on activities that exist, 2 on deleted activities');
    expect(rock.events.filter((event) => event === 'GET /ContentChannelItems')).toHaveLength(3);
  });

  it.each(['/AttributeValues', '/ContentChannelItems'])('deletes nothing when Rock answers %s with something else than a list', async (path) => {
    const rock = fake({ attributes: [existing], values: held([500]), items: [500] });
    const answer = rock.deps.fetch;
    rock.deps.fetch = async (url, init) => (new URL(url).pathname.endsWith(path) ? new Response('<html></html>') : answer(url, init));
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(1);
    expect(writes(rock.events)).toEqual([]);
  });

  it('writes nothing in a dry run', async () => {
    const rock = fake({ attributes: [existing] });
    expect(await rock.run('--env', 'preview', '--remove')).toBe(0);
    expect(writes(rock.events)).toEqual([]);
  });

  it('saves the field list, deletes only this field and reads it back', async () => {
    const rock = fake({ attributes: [existing], values: [{ AttributeId: 9100, Value: '' }] });
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(0);
    expect(writes(rock.events)).toEqual(['DELETE /Attributes/9100']);
    expect(rock.events.indexOf('FILE')).toBeLessThan(rock.events.indexOf('DELETE /Attributes/9100'));
    expect(rock.attributes).toEqual([DURATION]);
  });

  it('fails when the field is still there after the delete', async () => {
    const rock = fake({ attributes: [existing] });
    rock.state.remove = () => {};
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(1);
  });

  it('has nothing to do when there is no field', async () => {
    const rock = fake();
    expect(await rock.run('--env', 'preview', '--remove', '--apply')).toBe(0);
    expect(writes(rock.events)).toEqual([]);
  });
});
