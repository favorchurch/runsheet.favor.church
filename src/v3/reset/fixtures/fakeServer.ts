import { RESET_MARK_FIELD_KEY, RESET_POINT_FIELD_KEY, type ChangeSince, type EditingNow, type PutBackPreview, type ResetFacts } from '@/lib/v3/reset/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { ResetClient } from '../client';

type Mark = 'begun' | 'done' | 'void';
interface Operation {
  revision: number;
  kind: 'reset' | 'put-back';
  requestKey: string;
  of: number | null;
  mark: Mark | null;
  before: PlanActivity[];
  wanted: Array<PlanActivity & { from: number | null }>;
}
interface Held {
  rows: PlanActivity[];
  /** The activity each row made by a put back stands for. */
  copies: Record<number, number>;
  operations: Operation[];
  entries: V3ChangeLogEntry[];
  revision: number;
  nextId: number;
  /** How the coming steps go: `stop` part way, `refuse` before anything is written, or end with the first activity not as it was. */
  next: 'stop' | 'refuse' | 'differ' | null;
}

export interface FakeResetOptions {
  rows: PlanActivity[];
  template: { name: string; rows: PlanActivity[] } | null;
  /** The newest version before anything here. */
  revision?: number;
  next?: Held['next'];
  editing?: EditingNow | null;
  delayMs?: number;
  /** Keeps what it holds across a reload of the page. */
  store?: { load(): string | null; save(text: string): void };
}

const ME = 'Mara Santos';
const content = ({ title, durationMinutes, detail, songItemId, people, teamNotes, section }: PlanActivity) =>
  JSON.stringify([title, durationMinutes, detail, songItemId, people, teamNotes, section ?? null]);

/** The made-up Rock and version store behind a reset: it answers as the server actions do. Nothing leaves the browser. */
export function fakeResetServer({ rows, template, revision = 5, next = null, editing = null, delayMs = 0, store }: FakeResetOptions) {
  const kept = store?.load();
  const held: Held = kept ? (JSON.parse(kept) as Held) : { rows, copies: {}, operations: [], entries: [], revision, nextId: 5000, next };
  let editor = editing;
  let delay = delayMs;
  /** Someone else's page is stepping an open reset right now. */
  let stepping = false;
  const keep = () => store?.save(JSON.stringify(held));
  const answer = async <T>(value: () => T): Promise<T> => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    return value();
  };

  /** Differs whenever the rows do, in what they hold or in which ones they are. */
  const seen = () => {
    let hash = 7;
    for (const char of JSON.stringify(held.rows.map((row) => [row.id, content(row)]))) hash = (hash * 31 + char.charCodeAt(0)) % 2_147_483_647;
    return String(hash);
  };
  const facts = (): ResetFacts => ({
    status: 'ready',
    activityCount: held.rows.length,
    template: { id: 900, name: template!.name, activityCount: template!.rows.length, updatedAt: '2026-12-02T09:30:00' },
    seen: seen(),
    editing: editor,
    blocked: null,
  });
  const log = (fieldKey: string, summary: string, beforeValue: string, afterValue: string) => {
    held.revision += 1;
    const minutes = held.entries.length;
    held.entries.unshift({
      id: 9000 + held.revision,
      channelId: 2291,
      revision: held.revision,
      entryIndex: 0,
      actorPersonId: 1,
      actorDisplayName: ME,
      changedAt: new Date(Date.parse('2026-12-12T23:50:00.000Z') + minutes * 30_000).toISOString(),
      itemId: null,
      fieldKey,
      beforeValue,
      afterValue,
      summary,
    });
    return held.revision;
  };
  const markAs = (operation: Operation, mark: Mark) => {
    operation.mark = mark;
    log(RESET_MARK_FIELD_KEY, 'mark', mark, String(operation.revision));
  };
  const latest = () => held.operations.filter(({ mark }) => mark !== 'void').at(-1);
  const isMade = (operation: Operation) => (row: Operation['wanted'][number]) => held.rows.some(({ id }) => id === row.id) || operation.mark === 'done';
  const leaving = (operation: Operation) => operation.before.filter(({ id }) => !operation.wanted.some((row) => row.id === id) && held.rows.some((row) => row.id === id));
  const progress = (operation: Operation) => ({
    done: operation.wanted.filter(isMade(operation)).length + operation.before.length - leaving(operation).length,
    total: operation.wanted.length + operation.before.length,
  });
  const start = (operation: Omit<Operation, 'revision' | 'mark'>, summary: string) => {
    const made = { ...operation, mark: null, revision: log(RESET_POINT_FIELD_KEY, summary, 'hash', operation.requestKey) };
    held.operations.push(made);
    keep();
    return { status: 'started' as const, revision: made.revision };
  };
  const activities = (count: number) => `${count} ${count === 1 ? 'activity' : 'activities'}`;

  const standsFor = (id: number): number => (held.copies[id] === undefined ? id : standsFor(held.copies[id]));
  const preview = (revisionOf: number): PutBackPreview | null => {
    const target = held.operations.find((operation) => operation.revision === revisionOf);
    if (!target) return null;
    const last = latest();
    const undone = last?.kind === 'put-back' && last.of === revisionOf && last.mark === 'done';
    const live = (id: number) => held.rows.find((row) => standsFor(row.id) === standsFor(id));
    const made = target.wanted.filter((row) => !target.before.some(({ id }) => id === row.id));
    const expected = undone ? target.before : [...target.before.filter(({ id }) => live(id)), ...(target.mark === 'done' ? made : made.filter(({ id }) => live(id)))];
    const changes: ChangeSince[] = [
      ...held.rows.filter((row) => !expected.some(({ id }) => standsFor(id) === standsFor(row.id))).map((row): ChangeSince => ({ kind: 'added', activity: row.titleText })),
      ...expected.flatMap((row): ChangeSince[] => {
        const now = live(row.id);
        if (!now) return [{ kind: 'removed', activity: row.titleText }];
        return content(now) === content(row) ? [] : [{ kind: 'changed', activity: now.titleText }];
      }),
    ];
    const staying = held.rows.filter((row) => target.before.some(({ id }) => standsFor(id) === standsFor(row.id)));
    return { status: 'ready', back: target.before.length, go: held.rows.length - staying.length, changes, moved: false, editing: editor, seen: seen() };
  };

  const client: ResetClient = {
    read: () => answer(() => (template ? facts() : { status: 'none' })),
    start: ({ requestKey, seen: shown }) =>
      answer(() => {
        const again = held.operations.find((operation) => operation.requestKey === requestKey);
        if (again) return { status: 'started', revision: again.revision };
        if (!template) return { status: 'none' };
        if (latest()?.mark === 'begun') return { status: 'busy', by: ME };
        if (shown !== seen()) return { status: 'changed', facts: facts() };
        if (editor) return { status: 'editing', ...editor };
        const wanted = template.rows.map((row) => ({ ...row, id: held.nextId++, from: null }));
        return start(
          { kind: 'reset', requestKey, of: null, before: held.rows, wanted },
          `Reset to template "${template.name}". ${activities(held.rows.length)} replaced by ${wanted.length}.`,
        );
      }),
    step: (asked) =>
      answer(() => {
        const operation = latest();
        if (!operation || operation.revision < asked) return { status: 'failed', reason: 'not-found', error: 'This reset was not found, so nothing was changed. Start it again.' };
        if (operation.revision !== asked) return { status: 'stopped', reason: 'replaced', changed: true, error: 'A later reset or put back took over.' };
        if (operation.mark === 'done') return { status: 'done' };
        if (held.next === 'refuse') {
          held.next = null;
          markAs(operation, 'void');
          keep();
          return { status: 'stopped', reason: 'rock', changed: false, error: 'Rock stopped answering.' };
        }
        const missing = operation.wanted.filter((row) => !isMade(operation)(row));
        if (operation.mark === null) {
          markAs(operation, 'begun');
          // The first step makes the first half of the rows, under those that are there.
          const half = missing.slice(0, Math.ceil(missing.length / 2));
          for (const { from, ...row } of half) {
            if (from !== null) held.copies[row.id] = from;
            held.rows = [...held.rows, row];
          }
          keep();
          return { status: 'working', ...progress(operation) };
        }
        if (held.next === 'stop') {
          held.next = null;
          keep();
          return { status: 'stopped', reason: 'rock', changed: true, error: 'Rock stopped answering.' };
        }
        for (const { from, ...row } of missing) if (from !== null) held.copies[row.id] = from;
        held.rows = operation.wanted.map(({ from: _from, ...row }) => row);
        markAs(operation, 'done');
        const differs = held.next === 'differ';
        if (differs) held.next = null;
        keep();
        return differs ? { status: 'differs', activities: [held.rows[0].titleText] } : { status: 'done' };
      }),
    previewPutBack: (revisionOf) => answer(() => preview(revisionOf) ?? { status: 'failed', reason: 'not-found', error: 'There is no saved runsheet for this version.' }),
    startPutBack: ({ revision: of, requestKey, seen: shown }) =>
      answer(() => {
        const again = held.operations.find((operation) => operation.requestKey === requestKey);
        if (again) return { status: 'started', revision: again.revision };
        const now = preview(of);
        if (!now) return { status: 'failed', reason: 'not-found', error: 'There is no saved runsheet for this version.' };
        if (shown !== now.seen) return { status: 'changed', preview: now };
        const { before } = held.operations.find((operation) => operation.revision === of)!;
        const wanted = before.map((row) => {
          const live = held.rows.find(({ id }) => standsFor(id) === standsFor(row.id));
          return live ? { ...row, id: live.id, from: null } : { ...row, id: held.nextId++, from: row.id };
        });
        const back = wanted.filter(({ from }) => from !== null).length;
        return start({ kind: 'put-back', requestKey, of, before: held.rows, wanted }, `Put the runsheet back from before "${template?.name}". ${activities(back)} came back, ${now.go} removed.`);
      }),
    readOpen: () =>
      answer(() => {
        const operation = latest();
        if (operation?.mark !== 'begun') return { status: 'none' };
        const { revision: at, kind, of } = operation;
        return { status: 'open', revision: at, kind, template: template?.name ?? '', by: ME, at: '2026-12-12T23:50:00.000Z', running: stepping, ...progress(operation), putBack: of ?? at };
      }),
  };

  return {
    client,
    rows: () => held.rows,
    entries: () => held.entries,
    /** The activity a row stands for: itself, or the one a put back made it from. */
    standsFor,
    /** Someone changes an activity's title. */
    rename(id: number, title: string) {
      held.rows = held.rows.map((row) => (row.id === id ? { ...row, title, titleText: title } : row));
      held.revision += 1;
      keep();
    },
    setEditing(now: EditingNow | null) {
      editor = now;
    },
    setStepping(on: boolean) {
      stepping = on;
    },
    /** How long each answer takes. */
    slow(ms: number) {
      delay = ms;
    },
    /** How the coming steps go. */
    setNext(how: Held['next']) {
      held.next = how;
    },
  };
}

export type FakeResetServer = ReturnType<typeof fakeResetServer>;
