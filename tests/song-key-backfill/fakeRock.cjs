// A fake Rock and a fake version store behind one fetch, for the song backfill (runsheet 251): the
// Jest tests use it in process, and the plain-shell test preloads it into the script's own process.
// Nothing here reaches the network. Every name and person is made up.
const ROCK = 'https://rock-preview.favor.church/api';
const STORE = 'https://store.test.invalid';
const KEY = 'fake-rock-key-7f3a';
const PERSON = { id: 900, firstName: 'Kai', lastName: 'Operator' };

const ATTRIBUTES = [
  [7001, 'ACTIVITYTITLE'],
  [8432, 'DURATION'],
  [7002, 'SONGITEMID'],
  [7100, 'SONGKEYS'],
  [7619, 'LIGHTING'],
].map(([Id, Key]) => ({ Id, Key, Name: Key, FieldTypeId: 1 }));

function createFakeRock({ bne = false, prod = false } = {}) {
  const base = prod ? 'https://rock.favor.church/api' : ROCK;
  const state = {
    keyPerson: PERSON.id,
    channels: new Map(),
    items: new Map(),
    nextValueId: 5000,
    requests: [],
    writes: [],
    versions: [],
    /** Set by a test: (method, path, body) => a Response to answer with instead, or undefined. */
    intercept: null,
  };

  const channel = (Id, Name, ContentChannelTypeId = 13) =>
    state.channels.set(Id, { Id, Name, ContentChannelTypeId, ForeignId: null, ItemsManuallyOrdered: true });
  function item(Id, ContentChannelId, Order, title, values = {}) {
    const row = { Id, ContentChannelId, ContentChannelTypeId: 13, Title: title.replace(/<[^>]*>/g, ''), Order, values: new Map() };
    state.items.set(Id, row);
    for (const [key, Value] of Object.entries({ ACTIVITYTITLE: title, ...values })) setValue(Id, key, Value);
    return row;
  }
  function setValue(itemId, key, Value) {
    const row = state.items.get(itemId);
    const held = row.values.get(key);
    if (held) held.Value = Value;
    else row.values.set(key, { Id: state.nextValueId++, Value });
  }

  channel(1, 'MNL Crowne // December 31, 2026 // 5PM');
  item(101, 1, 1, 'Welcome', { DURATION: '5', LIGHTING: 'private cue' });
  item(102, 1, 2, '<p>River Song (E)</p>', { DURATION: '6', LIGHTING: 'warm' });
  item(103, 1, 3, 'Morning Mercies (Bb-B)', { SONGITEMID: '902', DURATION: '7' });
  item(104, 1, 4, 'Harbour Light', { SONGITEMID: '0' });
  channel(2, 'MNL Crowne // January 3, 2027 // 10AM');
  item(201, 2, 1, 'River Song (D)', {});
  channel(3, 'MNL Crowne // January 3, 2027 // 4PM');
  item(301, 3, 1, 'Morning Mercies (G)', { SONGITEMID: '902' });
  channel(4, 'MNL // Runsheet Master Template');
  item(401, 4, 1, 'River Song (E)', {});
  if (bne) {
    channel(5, 'BNE City // January 3, 2027 // 9AM');
    item(501, 5, 1, 'River Song (A)', {});
  }
  channel(18, 'Song Library', 9);
  item(901, 18, 1, 'River Song', { SONGKEYS: 'G' });
  item(902, 18, 2, 'Morning Mercies', {});
  item(903, 18, 3, 'Harbour Light', {});

  const view = ({ values, ...row }) => ({
    ...row,
    AttributeValues: Object.fromEntries(Array.from(values, ([key, held]) => [key, { Value: held.Value }])),
  });
  const answer = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const valueById = (id) => {
    for (const row of state.items.values()) for (const held of row.values.values()) if (held.Id === id) return held;
    return null;
  };

  function rockGet(path, filter, headers) {
    const after = Number(/Id gt (\d+)/.exec(filter)?.[1] ?? 0);
    if (path === '/People/GetCurrentPerson') {
      if (headers['Authorization-Token'] !== KEY) return answer({}, 401);
      return answer(state.keyPerson ? { Id: state.keyPerson } : {});
    }
    if (path === '/People') {
      const id = Number(/^Id eq (\d+)/.exec(filter)?.[1]);
      return answer(id === PERSON.id ? [{ Id: id, FirstName: PERSON.firstName, LastName: PERSON.lastName, PrimaryCampusId: 1 }] : []);
    }
    // Manila staff: may edit Manila's runsheets and no other campus's.
    if (path === '/GroupMembers') return answer([{ Id: 1, GroupId: 32894, GroupRoleId: 1, GroupTypeId: 28 }]);
    if (path === '/Groups') {
      // Asked by type for the names, and by id for whether the group is active: only an active group gives access.
      const asked = filter === 'GroupTypeId eq 28' || /(?:^|[( ])Id eq 32894\b/.test(filter);
      return answer(asked ? [{ Id: 32894, GroupTypeId: 28, Name: 'MNL Staff', ParentGroupId: 32893, IsActive: true }] : []);
    }
    if (path === '/GroupTypeRoles') return answer([{ Id: 20, IsLeader: true, Name: 'Leader' }]);
    if (path === '/EntityTypes') return answer([{ Id: 88 }]);
    if (path === '/Attributes') return answer(ATTRIBUTES);
    const one = /^\/ContentChannels\/(\d+)$/.exec(path);
    if (one) {
      const found = state.channels.get(Number(one[1]));
      return found ? answer(found) : answer({ Message: 'Not found' }, 404);
    }
    if (path === '/ContentChannels') {
      return answer(Array.from(state.channels.values()).filter((c) => c.ContentChannelTypeId === 13 && c.Id > after));
    }
    if (path === '/ContentChannelItems') {
      const inChannel = /^ContentChannelId eq (\d+)/.exec(filter)?.[1];
      const ids = Array.from(filter.matchAll(/(?:^| or )Id eq (\d+)/g), (m) => Number(m[1]));
      const rows = Array.from(state.items.values())
        .filter((row) => (inChannel ? row.ContentChannelId === Number(inChannel) && row.Id > after : ids.includes(row.Id)))
        .sort((a, b) => a.Order - b.Order);
      return answer(rows.map(view));
    }
    if (path === '/AttributeValues') {
      const row = state.items.get(Number(/EntityId eq (\d+)/.exec(filter)?.[1]));
      const attribute = ATTRIBUTES.find((a) => a.Id === Number(/AttributeId eq (\d+)/.exec(filter)?.[1]));
      const held = row?.values.get(attribute?.Key);
      return answer(held ? [{ Id: held.Id, AttributeId: attribute.Id, Value: held.Value }] : []);
    }
    return answer([]);
  }

  function rockWrite(method, path, body) {
    state.writes.push({ method, path, body });
    const itemPath = /^\/ContentChannelItems\/(\d+)$/.exec(path);
    if (method === 'PATCH' && itemPath) {
      Object.assign(state.items.get(Number(itemPath[1])), body);
      return answer(null);
    }
    const valuePath = /^\/AttributeValues\/(\d+)$/.exec(path);
    if (method === 'PATCH' && valuePath) {
      valueById(Number(valuePath[1])).Value = body.Value;
      return answer(null);
    }
    if (method === 'POST' && path === '/AttributeValues') {
      setValue(body.EntityId, ATTRIBUTES.find((a) => a.Id === body.AttributeId).Key, body.Value);
      return answer(state.nextValueId);
    }
    return answer({ Message: 'The fake takes no such write' }, 400);
  }

  const entriesOf = (version) =>
    version.p_entries.map((entry, index) => ({
      id: version.revision * 1000 + index,
      channel_id: version.p_channel_id,
      revision: version.revision,
      entry_index: index,
      actor_person_id: version.p_actor_person_id,
      actor_display_name: version.p_actor_display_name,
      changed_at: '2026-12-31T08:00:00.000Z',
      ...entry,
    }));

  function store(method, url, body) {
    const channelId = Number(/^eq\.(\d+)$/.exec(url.searchParams.get('channel_id') ?? '')?.[1]);
    const mine = state.versions.filter((v) => v.p_channel_id === channelId).reverse();
    if (method === 'POST' && url.pathname.endsWith('_append_changes')) {
      const version = { ...body, revision: state.versions.filter((v) => v.p_channel_id === body.p_channel_id).length + 1 };
      state.versions.push(version);
      return answer(entriesOf(version));
    }
    if (url.pathname.endsWith('_change_log')) return answer(mine.flatMap(entriesOf));
    if (url.pathname.endsWith('_version_snapshots')) {
      return answer(mine.map((v) => ({
        id: v.revision, channel_id: channelId, revision: v.revision, actor_person_id: v.p_actor_person_id,
        actor_display_name: v.p_actor_display_name, created_at: '2026-12-31T08:00:00.000Z', summary: v.p_snapshot_summary, snapshot: v.p_snapshot,
      })));
    }
    return answer([]);
  }

  async function fetch(input, init = {}) {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const isStore = url.origin === STORE;
    if (!isStore && !url.href.startsWith(`${base}/`)) throw new Error(`The fake answers no request to ${url.host}`);
    const path = isStore ? url.pathname : url.pathname.replace(/^\/api/, '');
    state.requests.push(`${method} ${path}`);
    const instead = state.intercept?.(method, path, body, url.searchParams);
    if (instead) return instead;
    if (isStore) return store(method, url, body);
    return method === 'GET' ? rockGet(path, url.searchParams.get('$filter') ?? '', init.headers ?? {}) : rockWrite(method, path, body);
  }

  return {
    state,
    fetch,
    setValue,
    value: (itemId, key) => state.items.get(itemId).values.get(key)?.Value,
    env: {
      ROCK_API_URL: base,
      ROCK_API_KEY: KEY,
      RUNSHEET_V3_STORE_URL: STORE,
      RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'fake-store-key-91c2',
      RUNSHEET_V3_STORE_TABLE_PREFIX: 'test_v3_',
    },
  };
}

module.exports = { createFakeRock, KEY, PERSON };
