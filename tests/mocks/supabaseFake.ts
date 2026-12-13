/**
 * In-memory stand-in for the slice of the supabase-js query builder the app
 * uses: from().select/insert/update, eq, order, limit, single, maybeSingle.
 * Filters run against stored rows when the query is awaited, so conditional
 * updates (`.eq('status', 'pending')`) behave like Postgres row matching.
 */

type Row = Record<string, any>;

export interface PartialUniqueIndex {
  column: string;
  where: (row: Row) => boolean;
}

export interface FakeSupabaseCall {
  table: string;
  op: 'select' | 'insert' | 'update';
  filters: Array<[string, unknown]>;
  payload?: Row;
}

export interface FakeSupabase {
  tables: Map<string, Row[]>;
  /** Queued failures: the next query of this op returns the error instead of running. */
  failures: Array<{ op: FakeSupabaseCall['op']; error: { code?: string; message: string } }>;
  failNext(op: FakeSupabaseCall['op'], error?: { code?: string; message: string }): void;
  calls: FakeSupabaseCall[];
  client: { from(table: string): FakeQuery };
  rows(table: string): Row[];
}

let idCounter = 0;
function nextUuid(): string {
  idCounter += 1;
  return `00000000-0000-4000-8000-${String(idCounter).padStart(12, '0')}`;
}

const INSERT_DEFAULTS = (): Row => {
  const now = new Date().toISOString();
  return {
    status: 'pending',
    venue: null,
    source: 'runsheet',
    source_ref: null,
    resolved_by_person_id: null,
    created_runsheet_ids: [],
    created_at: now,
    updated_at: now,
    resolved_at: null,
  };
};

class FakeQuery implements PromiseLike<{ data: any; error: any }> {
  private op: FakeSupabaseCall['op'] = 'select';
  private payload?: Row;
  private filters: Array<[string, unknown]> = [];
  private orders: Array<[string, boolean]> = [];
  private limitN?: number;
  private mode: 'many' | 'single' | 'maybeSingle' = 'many';
  private executed = false;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
    private readonly unique: PartialUniqueIndex[],
  ) {}

  select(_columns?: string) {
    return this;
  }
  insert(row: Row) {
    this.op = 'insert';
    this.payload = row;
    return this;
  }
  update(patch: Row) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push([column, value]);
    return this;
  }
  order(column: string, opts: { ascending?: boolean } = {}) {
    this.orders.push([column, opts.ascending !== false]);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  single() {
    this.mode = 'single';
    return this;
  }
  maybeSingle() {
    this.mode = 'maybeSingle';
    return this;
  }

  then<A = { data: any; error: any }, B = never>(
    onFulfilled?: ((value: { data: any; error: any }) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: any) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.execute()).then(onFulfilled, onRejected);
  }

  private violatesUnique(candidate: Row, rows: Row[], self?: Row): boolean {
    return this.unique.some(
      (idx) =>
        idx.where(candidate) &&
        rows.some((r) => r !== self && idx.where(r) && r[idx.column] === candidate[idx.column]),
    );
  }

  private execute(): { data: any; error: any } {
    // Real query builders are single-use; reusing one stacks stale filters.
    if (this.executed) throw new Error('Supabase query builder reused after it ran.');
    this.executed = true;
    this.db.calls.push({ table: this.table, op: this.op, filters: [...this.filters], payload: this.payload });
    const failure = this.db.failures.findIndex((f) => f.op === this.op);
    if (failure >= 0) return { data: null, error: this.db.failures.splice(failure, 1)[0].error };
    const rows = this.db.rows(this.table);
    const matches = (r: Row) => this.filters.every(([c, v]) => r[c] === v);
    let result: Row[];

    if (this.op === 'insert') {
      const row = { id: nextUuid(), ...INSERT_DEFAULTS(), ...structuredClone(this.payload) };
      if (this.violatesUnique(row, rows)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      rows.push(row);
      result = [row];
    } else if (this.op === 'update') {
      const targets = rows.filter(matches);
      for (const target of targets) {
        const next = { ...target, ...structuredClone(this.payload) };
        if (this.violatesUnique(next, rows, target)) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        }
      }
      for (const target of targets) Object.assign(target, structuredClone(this.payload));
      result = targets;
    } else {
      result = rows.filter(matches);
      for (const [column, asc] of [...this.orders].reverse()) {
        result = [...result].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (asc ? 1 : -1));
      }
      if (this.limitN !== undefined) result = result.slice(0, this.limitN);
    }

    const copies = result.map((r) => structuredClone(r));
    if (this.mode === 'many') return { data: copies, error: null };
    if (copies.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple rows' } };
    if (copies.length === 0) {
      return this.mode === 'single'
        ? { data: null, error: { code: 'PGRST116', message: 'no rows' } }
        : { data: null, error: null };
    }
    return { data: copies[0], error: null };
  }
}

export function createFakeSupabase(unique: Record<string, PartialUniqueIndex[]> = {}): FakeSupabase {
  const db: FakeSupabase = {
    tables: new Map(),
    calls: [],
    failures: [],
    failNext(op, error = { code: 'XX000', message: 'injected failure' }) {
      db.failures.push({ op, error });
    },
    rows(table: string) {
      if (!db.tables.has(table)) db.tables.set(table, []);
      return db.tables.get(table)!;
    },
    client: { from: (table: string) => new FakeQuery(db, table, unique[table] || []) },
  };
  return db;
}
