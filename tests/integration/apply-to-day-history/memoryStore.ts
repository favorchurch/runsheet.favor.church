/**
 * An in-memory stand-in for the V3 store (PostgREST) that keeps what it is sent: one revision per
 * append per channel, the change log with its paging filters, and version snapshots.
 */

interface LogRow {
  id: number;
  channel_id: number;
  revision: number;
  entry_index: number;
  actor_person_id: number;
  actor_display_name: string;
  changed_at: string;
  item_id: number | null;
  field_key: string;
  before_value: string | null;
  after_value: string | null;
  summary: string;
}

interface SnapshotRow {
  channel_id: number;
  revision: number;
  snapshot: Record<string, unknown>;
}

export function configureMemoryStore() {
  const log: LogRow[] = [];
  const snapshots: SnapshotRow[] = [];
  const revisions = new Map<number, number>();
  /** Every GET path, to prove what was not read. */
  const reads: string[] = [];
  const clock = { offsetMs: 0 };
  /** Set to refuse an append, as a store that is down would. */
  const faults: { append?: (entries: any[]) => boolean } = {};

  const respond = (payload: unknown, status = 200) =>
    ({ ok: status < 300, status, text: async () => JSON.stringify(payload) }) as Response;
  const operand = (value: string | null, operator: string) => (value?.startsWith(`${operator}.`) ? value.slice(operator.length + 1) : null);

  const fetchStore = async (rawUrl: unknown, init?: { method?: string; body?: unknown }) => {
    const url = new URL(String(rawUrl));
    const path = url.pathname;
    const query = url.searchParams;

    if (path.includes('/rpc/')) {
      const body = JSON.parse(String(init?.body));
      if (faults.append?.(body.p_entries)) return respond({ message: 'down' }, 500);
      const revision = (revisions.get(body.p_channel_id) ?? 0) + 1;
      revisions.set(body.p_channel_id, revision);
      const rows: LogRow[] = body.p_entries.map((entry: any, index: number) => ({
        ...entry,
        id: log.length + index + 1,
        channel_id: body.p_channel_id,
        revision,
        entry_index: index,
        actor_person_id: body.p_actor_person_id,
        actor_display_name: body.p_actor_display_name,
        changed_at: new Date(Date.now() + clock.offsetMs).toISOString(),
      }));
      log.push(...rows);
      if (body.p_snapshot) snapshots.push({ channel_id: body.p_channel_id, revision, snapshot: body.p_snapshot });
      return respond(rows);
    }

    reads.push(path);
    const channel = Number(operand(query.get('channel_id'), 'eq'));
    if (path.endsWith('change_log')) {
      const since = Number(operand(query.get('revision'), 'gt') ?? 0);
      const cursor = /revision\.lt\.(\d+),and\(revision\.eq\.\d+,entry_index\.lt\.(\d+)\)/.exec(query.get('or') ?? '');
      const rows = log
        .filter((row) => row.channel_id === channel && row.revision > since)
        .filter((row) => !cursor || row.revision < Number(cursor[1]) || (row.revision === Number(cursor[1]) && row.entry_index < Number(cursor[2])))
        .sort((a, b) => b.revision - a.revision || b.entry_index - a.entry_index);
      return respond(rows.slice(0, Number(query.get('limit') ?? rows.length)));
    }
    if (path.endsWith('version_snapshots')) {
      const wanted = /^in\.\((.*)\)$/.exec(query.get('revision') ?? '')?.[1].split(',').map(Number);
      return respond(snapshots.filter((row) => row.channel_id === channel && (!wanted || wanted.includes(row.revision))));
    }
    if (path.endsWith('channel_revisions')) return respond([{ channel_id: channel, current_revision: revisions.get(channel) ?? 0 }]);
    return respond([]);
  };

  process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
  process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
  process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';
  global.fetch = fetchStore as unknown as typeof fetch;
  return { log, snapshots, reads, clock, faults };
}
