/**
 * An in-memory Rock for the leader roster tests: tables of rows, an OData
 * filter evaluator for the subset the reads use, `$select` projection (so a
 * field a read did not select never comes back), `$orderby`, `$top`, and
 * per-path faults. Only the tests import this.
 */
import { RockHttpError } from '@/server-actions/internal/rockFetch';

type Row = Record<string, any>;
export type FakeDb = Record<string, Row[]>;

type Token = string;
const TOKEN = /\s*(\(|\)|,|datetime'[^']*'|'(?:[^']|'')*'|[A-Za-z_][A-Za-z0-9_]*|-?\d+(?:\.\d+)?)/y;

function tokenize(filter: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < filter.length) {
    const m = TOKEN.exec(filter);
    if (!m) {
      if (filter.slice(TOKEN.lastIndex).trim() === '') break;
      throw new Error(`fake Rock cannot read filter near: ${filter.slice(TOKEN.lastIndex, TOKEN.lastIndex + 30)}`);
    }
    out.push(m[1]);
  }
  return out;
}

function literal(token: Token): unknown {
  if (token.startsWith("datetime'")) return token.slice(9, -1);
  if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
  if (token === 'true') return true;
  if (token === 'false') return false;
  if (token === 'null') return null;
  return Number(token);
}

const norm = (v: unknown) => (v === undefined ? null : v);

function compare(op: string, left: unknown, right: unknown): boolean {
  const a = norm(left);
  const b = norm(right);
  if (op === 'eq') return a === b || (a !== null && b !== null && String(a) === String(b));
  if (op === 'ne') return !compare('eq', a, b);
  if (a === null || b === null) return false;
  const [x, y] = typeof a === 'string' || typeof b === 'string' ? [String(a), String(b)] : [Number(a), Number(b)];
  return op === 'gt' ? x > y : op === 'ge' ? x >= y : op === 'lt' ? x < y : x <= y;
}

/** Compiles a Rock OData $filter into a row predicate. */
export function compileFilter(filter: string): (row: Row) => boolean {
  const tokens = tokenize(filter);
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  function primary(): (row: Row) => boolean {
    if (peek() === '(') {
      next();
      const inner = orExpr();
      if (next() !== ')') throw new Error('fake Rock: missing )');
      return inner;
    }
    if (peek() === 'substringof') {
      next();
      next();
      const needle = String(literal(next())).toLowerCase();
      next();
      const field = next();
      next();
      return (row) => String(norm(row[field]) ?? '').toLowerCase().includes(needle);
    }
    const field = next();
    const op = next();
    if (!['eq', 'ne', 'gt', 'ge', 'lt', 'le'].includes(op)) throw new Error(`fake Rock: unknown operator ${op} after ${field}`);
    const value = literal(next());
    return (row) => compare(op, row[field], value);
  }
  function andExpr(): (row: Row) => boolean {
    const parts = [primary()];
    while (peek() === 'and') {
      next();
      parts.push(primary());
    }
    return (row) => parts.every((p) => p(row));
  }
  function orExpr(): (row: Row) => boolean {
    const parts = [andExpr()];
    while (peek() === 'or') {
      next();
      parts.push(andExpr());
    }
    return (row) => parts.some((p) => p(row));
  }
  const predicate = orExpr();
  if (i < tokens.length) throw new Error(`fake Rock: trailing filter text at ${tokens[i]}`);
  return predicate;
}

function project(row: Row, select: string | undefined, expanded: ReadonlySet<string> = new Set()): Row {
  if (!select) return JSON.parse(JSON.stringify(row));
  const out: Row = {};
  const nested = new Map<string, string[]>();
  for (const raw of select.split(',')) {
    const field = raw.trim();
    if (!field) continue;
    const slash = field.indexOf('/');
    if (slash === -1) {
      if (field in row) out[field] = JSON.parse(JSON.stringify(row[field]));
    } else {
      const parent = field.slice(0, slash);
      nested.set(parent, [...(nested.get(parent) ?? []), field.slice(slash + 1)]);
    }
  }
  for (const [parent, fields] of nested) {
    // Rock returns a related collection only when $expand asks for it.
    if (!expanded.has(parent)) continue;
    const value = row[parent];
    if (Array.isArray(value)) out[parent] = value.map((item) => project(item, fields.join(',')));
    else if (value && typeof value === 'object') out[parent] = project(value, fields.join(','));
  }
  return out;
}

export interface FakeRockOptions {
  /** Paths that answer with this HTTP status, e.g. `{ '/PersonScheduleExclusions': 401 }`. */
  faults?: Record<string, number>;
  /** Faults for one call only: the path, and a test of that call's query parameters. */
  faultWhen?: { path: string; status: number; when: (params: Record<string, any>) => boolean }[];
}

export interface FakeRockCall {
  path: string;
  params: Record<string, any>;
  noCache: boolean;
}

/**
 * Returns a `rockGet` implementation over `db`, with the calls it saw. The
 * table name is the path without its slash (`/Groups` reads `db.Groups`).
 */
export function fakeRock(db: FakeDb, options: FakeRockOptions = {}) {
  const calls: FakeRockCall[] = [];
  const get = async (path: string, params: Record<string, any> = {}, noCache?: boolean): Promise<any> => {
    calls.push({ path, params, noCache: Boolean(noCache) });
    const status = options.faults?.[path] ?? options.faultWhen?.find((f) => f.path === path && f.when(params))?.status;
    if (status) throw new RockHttpError(status, `Rock API error: ${status} fake refusal for ${path}`);
    const table = db[path.replace(/^\//, '')];
    if (!table) throw new Error(`fake Rock has no table for ${path}`);
    let rows = params.$filter ? table.filter(compileFilter(String(params.$filter))) : [...table];
    const order = /^(\w+) (asc|desc)$/.exec(String(params.$orderby || ''));
    if (order) {
      const [, key, dir] = order;
      const sign = dir === 'desc' ? -1 : 1;
      rows = [...rows].sort((a, b) =>
        typeof a[key] === 'number' && typeof b[key] === 'number'
          ? (a[key] - b[key]) * sign
          : String(a[key] ?? '').localeCompare(String(b[key] ?? '')) * sign,
      );
    } else {
      // Rock promises no order without $orderby.
      rows = [...rows].reverse();
    }
    if (params.$top !== undefined) rows = rows.slice(0, Number(params.$top));
    const expanded = new Set(String(params.$expand || '').split(',').map((s) => s.trim()).filter(Boolean));
    return rows.map((row) => project(row, params.$select, expanded));
  };
  return { get, calls, callsTo: (path: string) => calls.filter((c) => c.path === path) };
}
