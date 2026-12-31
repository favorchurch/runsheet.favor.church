/**
 * The changes a leader has made and Rock has not yet answered. It lives outside React so that
 * changing team, view or page loses none of them.
 *
 * A tapped add is held for HOLD_MS, during which it can be undone and nothing is sent. Changes then
 * go out one at a time in the order made, each under its own request id. A change never overtakes an
 * earlier unsent one for the same person or the same cell. A page that may be going away sends
 * everything unsent at once, in keepalive requests of a few changes each, and marks those that follow
 * an unfinished change; a change is only ever sent one of the two ways.
 */
import type { LeaderTeam, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { LEAVING_SEND_MAX } from '@/lib/v3/roster/leader/write/writeRules';
import type { LeaderWriteData, LeaderWriteFailure, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { photoHint } from '../leaderModel';
import type { AwayChange, Change, LeaderEditServices, Place } from '../edit/editTypes';
import { newRequestId, outcomeOf, placeLine, savedMessage } from '../edit/editModel';
import type { GridOp, ShownOccupant } from './gridOps';
import { markPeople, peopleKey, type MarkChange, type PeopleEntry, type PeopleKey } from './peopleCache';

export const HOLD_MS = 5000;
/** How many changes a leaving request holds, so that it ends well inside the route's time limit. */
const LEAVING_BATCH = 8;

export type SaveServices = Pick<LeaderEditServices, 'grid' | 'assign' | 'remove' | 'move' | 'resend' | 'markAccepted' | 'sendAway'>;

export interface SaveInput {
  team: LeaderTeam;
  change: Change;
  services: SaveServices;
  /** The leader chose to go ahead despite a conflict. */
  override?: boolean;
  /** A tapped add waits out its hold before it is sent. */
  hold?: boolean;
  /** Not sent before this settles: the editor's own history step, which would cancel the send's router slot. */
  after?: Promise<void>;
  id?: string;
  /** An earlier send under `id` was lost or unconfirmed, so Rock may hold the change from it. */
  mayHaveLanded?: boolean;
}

export interface SaveItem extends Required<Omit<SaveInput, 'hold' | 'after'>> {
  key: number;
  /** A tapped add: it keeps Undo until it is sent. */
  held: boolean;
  phase: 'held' | 'queued' | 'sending';
}

/** A change that did not land, or may not have. Listed until the leader answers it. */
export interface SaveFailure {
  key: number;
  team: LeaderTeam;
  change: Change;
  id: string;
  override: boolean;
  /** As `SaveInput.mayHaveLanded`: carried into a retry. */
  mayHaveLanded: boolean;
  services: SaveServices;
  /** The person, the position, the date and the time. */
  who: string;
  title: string;
  reason: string;
  /** `retry` asks again under the same id; `anyway` and `resend` are new requests. */
  action: 'retry' | 'anyway' | 'resend' | null;
  /** For `resend`: the entry Rock holds. */
  attendanceId?: number;
}

export interface Notice {
  text: string;
  n: number;
}

export interface SaveSnapshot {
  items: readonly SaveItem[];
  failures: readonly SaveFailure[];
  /** For the polite live region: what started saving, or was taken back. */
  announcement: Notice | null;
  /** The last change Rock confirmed, worded for the toast. */
  saved: Notice | null;
  /** Moves whenever anything here changes, confirmed grid changes included. */
  version: number;
}

export interface SaveQueueOptions {
  /** `Infinity` keeps a held change held (fixtures). */
  holdMs?: number;
  makeId?: () => string;
  now?: () => number;
  /** A failure while no roster screen is up to list it. */
  tellAway?: (failure: SaveFailure) => void;
}

const personIdOf = (change: Change) => (change.action === 'assign' ? change.person.personId : change.subject.personId);
export const nameOf = (change: Change) => (change.action === 'assign' ? change.person.name : change.subject.name);
/** Where the change lands; for the others, where the entry is. */
export const placeOfChange = (change: Change): Place => (change.action === 'assign' || change.action === 'move' ? change.to : change.at);
const placesOf = (change: Change): Place[] => (change.action === 'move' ? [change.from, change.to] : [placeOfChange(change)]);

const cellKey = (p: Place) => `cell:${p.locationId}:${p.scheduleId}:${p.date}`;
/** What two changes must not share for one to be sent ahead of the other. */
function keysOf(change: Change): string[] {
  const person = personIdOf(change);
  return [
    ...(person === null ? [] : [`person:${person}`]),
    ...placesOf(change).map(cellKey),
  ];
}
const sameRequest = (a: Change, b: Change) => a.action === b.action && nameOf(a) === nameOf(b) && keysOf(a).join() === keysOf(b).join();

/** The request a change is sent as, by whichever way it goes. */
export function requestOf(item: Pick<SaveItem, 'change' | 'id' | 'team' | 'override'>): AwayChange {
  const { change } = item;
  const base = { clientRequestId: item.id, groupId: item.team.groupId };
  const override = item.override ? { overrideConflicts: true } : {};
  switch (change.action) {
    case 'assign':
      return {
        action: 'assign',
        request: { ...base, locationId: change.to.locationId, scheduleId: change.to.scheduleId, date: change.to.date, personId: change.person.personId, ...override },
      };
    case 'move':
      return {
        action: 'move',
        request: { ...base, attendanceId: change.subject.attendanceId, date: change.from.date, toLocationId: change.to.locationId, toScheduleId: change.to.scheduleId, ...override },
      };
    case 'remove':
      return { action: 'remove', request: { ...base, attendanceId: change.subject.attendanceId } };
    default:
      return { action: change.action, request: { ...base, attendanceId: change.subject.attendanceId, ...override } };
  }
}

function write(item: SaveItem): Promise<LeaderWriteResult<LeaderWriteData>> {
  const { action, request } = requestOf(item);
  const method = action === 'mark-accepted' ? 'markAccepted' : action;
  return (item.services[method] as (input: object) => Promise<LeaderWriteResult<LeaderWriteData>>)(request);
}

const occupantAt = (change: Change, attendanceId: number, status: ShownOccupant['status']): ShownOccupant => ({
  attendanceId,
  personId: personIdOf(change),
  name: nameOf(change),
  status,
  declineReasonId: null,
  ...photoHint(change.action === 'assign' ? change.person : change.subject),
});

/**
 * The entry Rock now holds. They are on the Team grid, so its photo route decides, even for a guest
 * the picker would not say had a photo. With none, its empty 404 leaves the initials.
 */
const heldAt = (change: Change, attendanceId: number): ShownOccupant => {
  const occupant = occupantAt(change, attendanceId, 'needs-response');
  return occupant.photoPlace === 'picker' ? { ...occupant, hasPhoto: true, photoPlace: undefined } : occupant;
};

/** How a change still on its way reads on the grid. */
function pendingOps(item: SaveItem): GridOp[] {
  const { change } = item;
  const saving = { key: item.key, undo: item.held && item.phase !== 'sending' };
  // Below zero: not an entry Rock holds yet.
  const coming = (at: Place): GridOp => ({ op: 'put', at, occupant: { ...occupantAt(change, -item.key, 'needs-response'), saving } });
  const going = (attendanceId: number): GridOp => ({ op: 'mark', attendanceId, patch: { saving: { ...saving, leaving: true } } });
  switch (change.action) {
    case 'assign':
      return [coming(change.to)];
    case 'move':
      return [going(change.subject.attendanceId), coming(change.to)];
    case 'remove':
      return [going(change.subject.attendanceId)];
    default:
      return [{ op: 'mark', attendanceId: change.subject.attendanceId, patch: { saving } }];
  }
}

/** What Rock confirmed. `attendanceId` is the entry it holds now. */
function savedOps(change: Change, attendanceId: number): GridOp[] {
  switch (change.action) {
    case 'assign':
      return [{ op: 'put', at: change.to, occupant: heldAt(change, attendanceId) }];
    case 'move':
      return [
        { op: 'drop', attendanceId: change.subject.attendanceId },
        { op: 'put', at: change.to, occupant: heldAt(change, attendanceId) },
      ];
    case 'remove':
      return [{ op: 'drop', attendanceId: change.subject.attendanceId }];
    default:
      return [{ op: 'mark', attendanceId: change.subject.attendanceId, patch: { status: change.action === 'resend' ? 'needs-response' : 'confirmed' } }];
  }
}

/** Who gained or lost which assignment, for the people lists and their marks. */
function marksOf(change: Change, team: LeaderTeam, attendanceId: number): MarkChange[] {
  const personId = personIdOf(change);
  if (personId === null) return [];
  const mark = (type: MarkChange['type'], place: Place, id: number): MarkChange => ({ type, place, personId, attendanceId: id, team });
  switch (change.action) {
    case 'assign':
      return [mark('add', change.to, attendanceId)];
    case 'move':
      return [mark('remove', change.from, change.subject.attendanceId), mark('add', change.to, attendanceId)];
    case 'remove':
      return [mark('remove', change.at, change.subject.attendanceId)];
    default:
      return [];
  }
}

/** The person's entry in Rock's read of the date: in the cell the change named, not declined. */
function entryIn(grid: TeamGrid, change: Change, place: Place) {
  const cell = grid.occurrences
    .find((o) => o.scheduleId === place.scheduleId && o.date === place.date)
    ?.cells.find((c) => c.locationId === place.locationId);
  const personId = personIdOf(change);
  return cell?.occupants.find((o) => personId !== null && o.personId === personId && o.status !== 'declined') ?? null;
}

const entryById = (grid: TeamGrid, attendanceId: number) =>
  grid.occurrences.flatMap((o) => o.cells.flatMap((c) => c.occupants)).find((o) => o.attendanceId === attendanceId) ?? null;

/** Whether Rock's read of the date shows the change as made. A resend leaves nothing to see. */
function reflects(grid: TeamGrid, change: Change): boolean {
  switch (change.action) {
    case 'assign':
      return entryIn(grid, change, change.to) !== null;
    case 'move':
      return entryIn(grid, change, change.to) !== null && entryById(grid, change.subject.attendanceId) === null;
    case 'remove':
      return entryById(grid, change.subject.attendanceId) === null;
    case 'mark-accepted':
      return entryById(grid, change.subject.attendanceId)?.status === 'confirmed';
    case 'resend':
      return false;
  }
}

const NOT_DONE: Record<Change['action'], string> = {
  assign: 'Not added',
  move: 'Not moved',
  remove: 'Not removed',
  'mark-accepted': 'Not marked accepted',
  resend: 'Confirmation not sent',
};

const SENDING: Record<Change['action'], (change: Change) => string> = {
  assign: (c) => `Saving ${nameOf(c)} to ${placeLine(placeOfChange(c))}.`,
  move: (c) => `Moving ${nameOf(c)} to ${placeLine(placeOfChange(c))}. Saving.`,
  remove: (c) => `Removing ${nameOf(c)} from ${placeLine(placeOfChange(c))}. Saving.`,
  'mark-accepted': (c) => `Marking ${nameOf(c)} accepted. Saving.`,
  resend: (c) => `Resending the confirmation to ${nameOf(c)}.`,
};

/** `null` result: no answer came back. */
type Answer = LeaderWriteResult<LeaderWriteData> | null | 'offline';

/** The changes that share a person or a cell with an unfinished one, directly or through one another. */
function followersOf(away: SaveItem[], unfinished: SaveItem[]): Set<number> {
  const taken = new Set(unfinished.flatMap((i) => keysOf(i.change)));
  const followers = new Set<number>();
  for (const item of away) {
    const keys = keysOf(item.change);
    if (!keys.some((k) => taken.has(k))) continue;
    followers.add(item.key);
    for (const k of keys) taken.add(k);
  }
  return followers;
}

/**
 * A removal or move still unanswered that takes this person out of the cell this change puts them
 * in. Rock keeps one row for both, so the change may not be refused, and the removal (a move ends
 * with one) landing later would undo it.
 */
function removalBefore(change: Change, unfinished: SaveItem[]): AwayChange['awaits'] {
  if (change.action !== 'assign' && change.action !== 'move') return undefined;
  for (const { team, change: earlier } of unfinished) {
    if (earlier.action !== 'remove' && earlier.action !== 'move') continue;
    const left = earlier.action === 'move' ? earlier.from : earlier.at;
    if (personIdOf(earlier) !== personIdOf(change) || cellKey(left) !== cellKey(change.to)) continue;
    return { groupId: team.groupId, attendanceId: earlier.subject.attendanceId, date: left.date };
  }
  return undefined;
}

/**
 * The requests a leaving page makes. Changes sharing a person or a cell stay in one, in the order
 * made, even past LEAVING_BATCH. A chain past what the route takes is cut, and `followers` gains its
 * later parts: the part before them may not have landed.
 */
function leavingRequests(away: SaveItem[], followers: Set<number>): SaveItem[][] {
  let chains: { keys: string[]; items: SaveItem[] }[] = [];
  for (const item of away) {
    const keys = keysOf(item.change);
    const linked = chains.filter((c) => c.keys.some((k) => keys.includes(k)));
    chains = [
      ...chains.filter((c) => !linked.includes(c)),
      {
        keys: [...linked.flatMap((c) => c.keys), ...keys],
        items: [...linked.flatMap((c) => c.items), item].sort((a, b) => a.key - b.key),
      },
    ];
  }
  const requests: SaveItem[][] = [];
  for (const chain of chains) {
    for (let from = 0; from < chain.items.length; from += LEAVING_SEND_MAX) {
      const part = chain.items.slice(from, from + LEAVING_SEND_MAX);
      if (from > 0) for (const item of part) followers.add(item.key);
      const room = requests.find((r) => r.length + part.length <= LEAVING_BATCH);
      if (room) room.push(...part);
      else requests.push(part);
    }
  }
  return requests;
}

/** A change as it travels in a leaving request, saying what it follows. */
function leavingChange(item: SaveItem, followers: Set<number>, unfinished: SaveItem[]): AwayChange {
  if (!followers.has(item.key)) return requestOf(item);
  const awaits = removalBefore(item.change, unfinished);
  return { ...requestOf(item), follows: true, ...(awaits ? { awaits } : {}) };
}

/** Starts one leaving request at once. A request that fails is no answer for each of its changes. */
function sendLeaving(send: NonNullable<SaveServices['sendAway']>, batch: SaveItem[], changes: AwayChange[]): Promise<Answer[]> {
  const lost = () => batch.map(() => null);
  try {
    return send(changes).then((results) => batch.map((_, i) => results[i] ?? null), lost);
  } catch {
    return Promise.resolve(lost());
  }
}

export type SaveQueue = ReturnType<typeof createSaveQueue>;

export function createSaveQueue({ holdMs = HOLD_MS, makeId = newRequestId, now = Date.now, tellAway }: SaveQueueOptions = {}) {
  let items: SaveItem[] = [];
  let failures: SaveFailure[] = [];
  let announcement: Notice | null = null;
  let saved: Notice | null = null;
  let version = 0;
  let serial = 0;
  let sending = 0;
  /** Changes finished, per team: a read that started before one finished is older than it. */
  const finished = new Map<number, number>();
  const confirmed: { groupId: number; seq: number; ops: GridOp[] }[] = [];
  const people = new Map<string, PeopleEntry>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  let screens = 0;
  let gridShown = false;
  /** Saved since the app's page cache was last refreshed. */
  let dirty = false;
  let refresh: (() => void) | null = null;
  /** False once Rock could not even be read back: a page read now would likely fail too. */
  let reachable = true;
  let watching = false;

  let snapshot: SaveSnapshot = { items, failures, announcement, saved, version };
  const emit = () => {
    version += 1;
    snapshot = { items, failures, announcement, saved, version };
    watch();
    for (const listener of [...listeners]) listener();
  };

  const say = (text: string) => {
    announcement = { text, n: ++serial };
  };

  const idle = () => items.length === 0 && sending === 0;
  /** My roster, Home and Key roles are read again once no Team grid is on screen to be redrawn. */
  const refreshWhenFree = () => {
    if (!dirty || !idle() || gridShown || !refresh) return;
    // Next reloads the whole page when its read fails, which would lose the list of failures.
    if (!reachable || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    dirty = false;
    setTimeout(refresh, 0);
  };
  const onOnline = () => {
    reachable = true;
    refreshWhenFree();
  };

  const onPageHide = () => leave();
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') leave();
  };
  /** Listens for the page going away only while something is unsent. */
  function watch() {
    if (typeof window === 'undefined') return;
    const want = items.some((i) => i.phase !== 'sending');
    if (want === watching) return;
    watching = want;
    const method = want ? 'addEventListener' : 'removeEventListener';
    window[method]('pagehide', onPageHide);
    document[method]('visibilitychange', onVisibility);
  }

  const stopTimer = (key: number) => {
    clearTimeout(timers.get(key));
    timers.delete(key);
  };

  function add({ team, change, services, override = false, hold = false, after, id, mayHaveLanded = false }: SaveInput): boolean {
    // A second tap on the same thing before Rock has answered asks for nothing new.
    if (items.some((i) => i.team.groupId === team.groupId && sameRequest(i.change, change))) return false;
    failures = failures.filter((f) => !(f.team.groupId === team.groupId && sameRequest(f.change, change)));
    const key = ++serial;
    const waits = (hold && holdMs > 0) || Boolean(after);
    const item: SaveItem = { key, team, change, services, override, mayHaveLanded, id: id ?? makeId(), held: hold, phase: waits ? 'held' : 'queued' };
    items = [...items, item];
    if (hold && holdMs > 0 && Number.isFinite(holdMs)) timers.set(key, setTimeout(() => release(key), holdMs));
    void after?.then(() => release(key));
    say(hold ? `${SENDING.assign(change)} Undo is available.` : SENDING[change.action](change));
    emit();
    pump();
    return true;
  }

  const update = (key: number, patch: Partial<SaveItem>) => {
    items = items.map((i) => (i.key === key ? { ...i, ...patch } : i));
  };

  function release(key: number) {
    if (!items.some((i) => i.key === key && i.phase === 'held')) return;
    stopTimer(key);
    update(key, { phase: 'queued' });
    emit();
    pump();
  }

  /** Takes a change back before it is sent. Nothing reaches Rock. */
  function undo(key: number): boolean {
    const item = items.find((i) => i.key === key);
    if (!item || !item.held || item.phase === 'sending') return false;
    stopTimer(key);
    items = items.filter((i) => i.key !== key);
    say(`${nameOf(item.change)} taken out. Nothing was sent.`);
    emit();
    pump();
    return true;
  }

  function endHolds() {
    if (!items.some((i) => i.phase === 'held')) return;
    for (const item of items) if (item.phase === 'held') stopTimer(item.key);
    items = items.map((i) => (i.phase === 'held' ? { ...i, phase: 'queued' } : i));
    emit();
    pump();
  }

  /** The page may be going away: everything unsent goes now, in requests that outlive it. */
  function leave() {
    // Offline nothing can go: end the holds, and each is told as not sent.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return endHolds();
    const away = items.filter((i) => i.phase !== 'sending' && i.services.sendAway);
    if (away.length) {
      for (const item of away) stopTimer(item.key);
      const unfinished = items.filter((i) => i.phase === 'sending');
      const followers = followersOf(away, unfinished);
      const keys = new Set(away.map((i) => i.key));
      items = items.map((i) => (keys.has(i.key) ? { ...i, phase: 'sending' } : i));
      const send = away[0].services.sendAway as NonNullable<SaveServices['sendAway']>;
      // Nothing is awaited here, so every request is started while the page is still here.
      const requests = leavingRequests(away, followers).map((batch) => {
        const changes = batch.map((item) => leavingChange(item, followers, unfinished));
        return { batch, answered: sendLeaving(send, batch, changes) };
      });
      sending += requests.length;
      emit();
      // Answers are applied one request at a time, so that a date read again is never older than what is already shown.
      let settling = Promise.resolve();
      for (const { batch, answered } of requests) {
        void answered.then((results) => {
          settling = settling.then(async () => {
            for (let i = 0; i < batch.length; i++) await settle(batch[i], results[i]);
            sending -= 1;
            pump();
          });
        });
      }
    }
    endHolds();
  }

  function next(): SaveItem | undefined {
    const ahead = new Set<string>();
    for (const item of items) {
      if (item.phase === 'sending') continue;
      const keys = keysOf(item.change);
      if (item.phase === 'queued' && !keys.some((k) => ahead.has(k))) return item;
      for (const k of keys) ahead.add(k);
    }
    return undefined;
  }

  function pump() {
    if (sending > 0) return;
    const item = next();
    if (!item) {
      refreshWhenFree();
      return;
    }
    sending += 1;
    update(item.key, { phase: 'sending' });
    emit();
    void send(item).then(() => {
      sending -= 1;
      pump();
    });
  }

  async function send(item: SaveItem) {
    let answer: Answer;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) answer = 'offline';
    else {
      try {
        answer = await write(item);
      } catch {
        answer = null;
      }
    }
    await settle(item, answer);
  }

  /** The item is over: whatever Rock now holds goes on the grid, and older reads are out of date. */
  function finish(item: SaveItem, ops: GridOp[]) {
    const { groupId } = item.team;
    const seq = (finished.get(groupId) ?? 0) + 1;
    finished.set(groupId, seq);
    if (ops.length) confirmed.push({ groupId, seq, ops });
    items = items.filter((i) => i.key !== item.key);
    // With nothing waiting, an old "Saving" line must not be left for a screen reader to find.
    if (items.length === 0) announcement = null;
  }

  function land(item: SaveItem, attendanceId: number) {
    finish(item, savedOps(item.change, attendanceId));
    dirty = true;
    reachable = true;
    const marks = marksOf(item.change, item.team, attendanceId);
    for (const [key, entry] of people) {
      const result = markPeople(entry, marks);
      if (result !== entry.result) people.set(key, { ...entry, result });
    }
  }

  function fail(item: SaveItem, told: Pick<SaveFailure, 'title' | 'reason' | 'action' | 'attendanceId'>) {
    const { change, team, id, override, mayHaveLanded, services } = item;
    const failure: SaveFailure = {
      ...told,
      key: ++serial,
      team,
      change,
      id,
      override,
      mayHaveLanded,
      services,
      who: `${nameOf(change)} · ${placeLine(placeOfChange(change))}`,
    };
    failures = [...failures, failure];
    if (screens === 0) tellAway?.(failure);
  }

  async function settle(item: SaveItem, answer: Answer) {
    const { change } = item;
    const notDone = NOT_DONE[change.action];
    if (answer === 'offline') {
      finish(item, []);
      fail(item, { title: notDone, reason: 'You were offline, so nothing was sent.', action: 'retry' });
    } else if (answer === null) {
      await recheck(item, null);
    } else if (answer.ok) {
      land(item, 'attendanceId' in answer.data ? answer.data.attendanceId : 0);
      saved = { text: savedMessage(change), n: ++serial };
    } else {
      await refused(item, answer);
    }
    emit();
  }

  async function refused(item: SaveItem, failure: LeaderWriteFailure) {
    const { change } = item;
    if (failure.kind === 'refused') console.error('[v3-roster-leader] refused', failure.call, failure.status, failure.error);
    const outcome = outcomeOf(failure);
    const notDone = NOT_DONE[change.action];
    switch (failure.kind) {
      case 'confirmation-not-sent': {
        // The change is saved; only Rock's request to the person did not go out.
        const attendanceId = failure.saved.attendanceId;
        land(item, attendanceId);
        const reason = outcome.kind === 'unsent' ? outcome.message : failure.error;
        fail(item, { title: change.action === 'resend' ? notDone : 'Saved, not confirmed', reason, action: 'resend', attendanceId });
        return;
      }
      case 'conflict':
        finish(item, []);
        fail(item, { title: notDone, reason: `${outcome.kind === 'conflict' ? outcome.lines.join('. ') : failure.error}.`, action: 'anyway' });
        return;
      case 'unconfirmed':
      case 'partial':
      case 'stale':
      case 'duplicate':
        return recheck(item, failure);
      case 'not-found':
        // An entry that is not there was changed by someone else; a person who is not, was not.
        if (change.action !== 'assign') return recheck(item, failure);
        break;
      case 'refused':
      case 'write-failed':
        if (failure.move && failure.move.added !== false) return recheck(item, failure);
        break;
    }
    finish(item, []);
    fail(item, {
      title: notDone,
      reason: outcome.kind === 'retry' || outcome.kind === 'blocked' ? outcome.message : failure.error,
      action: outcome.kind === 'retry' ? 'retry' : null,
    });
  }

  /**
   * Rock may or may not hold the change (`failure` null: no answer at all), or someone else got
   * there first: the date is read again, and the grid shows what Rock holds.
   */
  async function recheck(item: SaveItem, failure: LeaderWriteFailure | null) {
    const { change } = item;
    const { date } = placeOfChange(change);
    const unsure = !failure || failure.kind === 'unconfirmed';
    // A move half Rock could not check is as unconfirmed as a whole write it could not.
    const halfUnknown = failure && 'move' in failure && (failure.move?.added === null || failure.move?.originalRemoved === null);
    const retried = { ...item, mayHaveLanded: item.mayHaveLanded || unsure || Boolean(halfUnknown) };
    const read = await item.services
      .grid({ groupId: item.team.groupId, from: date, to: date })
      .catch(() => null);
    const notDone = NOT_DONE[change.action];
    if (!read?.ok) {
      if (failure?.kind === 'not-found') {
        finish(item, []);
        fail(item, { title: notDone, reason: failure.error, action: null });
        return;
      }
      // Nobody knows what Rock holds, so a name being taken out stays out. An accept or a resend
      // never takes anyone out of a cell, so that entry stays.
      const takesOut = change.action === 'remove' || change.action === 'move';
      finish(item, takesOut ? [{ op: 'drop', attendanceId: change.subject.attendanceId }] : []);
      dirty = true;
      reachable = false;
      fail(retried, { title: 'May not have been saved', reason: 'Rock could not be read, so this change may have been saved.', action: 'retry' });
      return;
    }
    const held: GridOp = { op: 'date', date, occurrences: read.data.occurrences };
    const made = reflects(read.data, change);
    finish(item, [held]);
    dirty = true;
    reachable = true;
    // Rock was not as expected, so this team's kept people lists are read again when next opened.
    for (const [key, entry] of people) if (entry.groupId === item.team.groupId) people.set(key, { ...entry, readAt: 0 });
    // On a retry of a change that may have landed, one Rock shows is this one, whatever it answers now.
    if (!unsure && !(item.mayHaveLanded && made)) {
      // A refused move that got half way, or could not be checked, lands here: the server's words name the call.
      const outcome = outcomeOf(failure);
      const reason = failure.kind === 'refused' && (outcome.kind === 'blocked' || outcome.kind === 'stale') ? outcome.message : failure.error;
      fail(item, { title: notDone, reason, action: null });
    } else if (!made) {
      const heard = failure ? failure.error : 'We did not hear back from Rock.';
      fail(retried, {
        title: notDone,
        reason: change.action === 'resend' ? `${heard} The confirmation may not have been sent.` : `${heard} Rock does not show this change.`,
        action: 'retry',
      });
    } else if (change.action === 'assign' || change.action === 'move') {
      // It is there, but the confirmation request that follows the write may not have gone.
      fail(item, {
        title: 'Saved, not confirmed',
        reason: 'Rock shows this change, but may not have asked them to confirm.',
        action: 'resend',
        attendanceId: entryIn(read.data, change, change.to)?.attendanceId,
      });
    }
  }

  function dismiss(key: number) {
    failures = failures.filter((f) => f.key !== key);
    emit();
  }

  /** The leader's answer to a failure: the same request again, or the new one it offers. */
  function answerFailure(key: number) {
    const failure = failures.find((f) => f.key === key);
    if (!failure?.action) return;
    dismiss(key);
    const { team, change, services } = failure;
    const { override, id, mayHaveLanded } = failure;
    if (failure.action === 'retry') add({ team, change, services, override, id, mayHaveLanded });
    else if (failure.action === 'anyway') add({ team, change, services, override: true });
    else {
      const subject = {
        attendanceId: failure.attendanceId ?? 0,
        personId: personIdOf(change),
        name: nameOf(change),
      };
      add({ team, change: { action: 'resend', subject, at: placeOfChange(change) }, services, override: failure.override });
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    add,
    undo,
    endHolds,
    leave,
    answerFailure,
    dismiss,
    /** How many of a team's changes have finished: taken when a read starts. */
    seq: (groupId: number) => finished.get(groupId) ?? 0,
    /** What to lay over a grid of this team that was read after `since` changes had finished. */
    opsFor: (groupId: number, since: number): GridOp[] => [
      ...confirmed.filter((c) => c.groupId === groupId && c.seq > since).flatMap((c) => c.ops),
      ...items.filter((i) => i.team.groupId === groupId).flatMap(pendingOps),
    ],
    /** Changes still on their way, marked on people the same way confirmed ones are. */
    pendingMarks: (): MarkChange[] => items.flatMap((i) => marksOf(i.change, i.team, -i.key)),
    people: {
      get: (key: PeopleKey) => people.get(peopleKey(key)) ?? null,
      /** `since`: `seq` when the read started. A save finished after it leaves the list due again. */
      put: (key: PeopleKey, result: PeopleEntry['result'], since: number) => {
        const entry = { ...key, result, readAt: (finished.get(key.groupId) ?? 0) === since ? now() : 0 };
        people.set(peopleKey(key), entry);
        return entry;
      },
      drop: (key: PeopleKey) => people.delete(peopleKey(key)),
      entries: () => people.values(),
    },
    now,
    /** A roster screen is up: it lists failures itself. Returns its way out, which ends every hold. */
    attachScreen() {
      screens += 1;
      return () => {
        screens -= 1;
        if (screens === 0) {
          gridShown = false;
          endHolds();
          refreshWhenFree();
        }
      };
    },
    setGridShown(shown: boolean) {
      gridShown = shown;
      if (!shown) refreshWhenFree();
    },
    /** How the app's page cache is refreshed. Kept after the roster is left. */
    setRefresh(next: () => void) {
      refresh = next;
      window.addEventListener('online', onOnline);
    },
    /** Tests only: forget everything. */
    reset() {
      for (const key of [...timers.keys()]) stopTimer(key);
      items = [];
      failures = [];
      announcement = saved = null;
      finished.clear();
      confirmed.length = 0;
      people.clear();
      sending = 0;
      dirty = false;
      gridShown = false;
      screens = 0;
      refresh = null;
      reachable = true;
      emit();
    },
  };
}
