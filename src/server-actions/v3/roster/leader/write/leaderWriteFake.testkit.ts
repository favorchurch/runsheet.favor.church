/**
 * The write half of the in-memory Rock for the leader roster tests. It applies
 * Group Scheduler writes to the same tables the read fake serves, the way Rock
 * does: AddPending reuses a person's row in an occurrence (a removed or declined
 * row becomes pending again), Confirm and Remove change flags only, and a
 * removed row stays behind with both flags false. Faults are per
 * `<METHOD> <path>`. Only the tests import this.
 */
import { RockHttpError } from '@/server-actions/internal/rockFetch';
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';

/** A status that rejects the call (nothing applied), or a lost response: applied, then it throws. */
export type WriteFault = number | { status: number; applied?: boolean; times?: number };

export interface FakeWriteCall {
  method: 'PUT' | 'POST';
  path: string;
  params: Record<string, any>;
}

const PENDING = { RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false };

export function fakeRockWrites(db: FakeDb, options: { faults?: Record<string, WriteFault> } = {}) {
  const calls: FakeWriteCall[] = [];
  const faults = new Map<string, { status: number; applied: boolean; left: number }>();
  const setFault = (key: string, fault: WriteFault | null) => {
    if (fault === null) faults.delete(key);
    else if (typeof fault === 'number') faults.set(key, { status: fault, applied: false, left: Infinity });
    else faults.set(key, { status: fault.status, applied: fault.applied === true, left: fault.times ?? Infinity });
  };
  for (const [key, fault] of Object.entries(options.faults ?? {})) setFault(key, fault);
  let nextId = 900000;

  const take = (key: string) => {
    const fault = faults.get(key);
    if (!fault || fault.left <= 0) return null;
    fault.left -= 1;
    return fault;
  };
  const rejected = (key: string, status: number) => new RockHttpError(status, `Rock API error: ${status} fake ${key}`);
  const attendance = (id: number) => {
    const row = db.Attendances.find((a) => a.Id === Number(id));
    if (!row) throw rejected('missing attendance', 404);
    return row;
  };

  function apply(path: string, params: Record<string, any>) {
    if (path === '/Attendances/ScheduledPersonAddPending') {
      const occurrence = db.AttendanceOccurrences.find((o) => o.Id === Number(params.attendanceOccurrenceId));
      if (!occurrence) throw rejected('missing occurrence', 404);
      const aliases = db.PersonAlias.filter((a) => a.PersonId === Number(params.personId)).map((a) => a.Id);
      if (aliases.length === 0) throw rejected('missing person', 404);
      const rows = db.Attendances.filter((a) => a.OccurrenceId === occurrence.Id && aliases.includes(a.PersonAliasId));
      // Rock reuses the person's row; the newest one when a merge left several.
      const existing = rows.sort((a, b) => b.Id - a.Id)[0];
      if (existing) Object.assign(existing, PENDING, { DeclineReasonValueId: null });
      else db.Attendances.push({ Id: nextId++, OccurrenceId: occurrence.Id, PersonAliasId: aliases[0], ...PENDING, StartDateTime: occurrence.OccurrenceDate });
      return;
    }
    if (path === '/Attendances/ScheduledPersonConfirm') {
      Object.assign(attendance(params.attendanceId), { RSVP: 1, ScheduledToAttend: true, DeclineReasonValueId: null });
      return;
    }
    if (path === '/Attendances/ScheduledPersonRemove') {
      Object.assign(attendance(params.attendanceId), { RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false });
      return;
    }
    if (path === '/Attendances/ScheduledPersonSendConfirmationCommunication') {
      attendance(params.attendanceId);
      return;
    }
    throw new Error(`fake Rock cannot PUT ${path}`);
  }

  const put = async (path: string, params: Record<string, any> = {}): Promise<any> => {
    calls.push({ method: 'PUT', path, params });
    const key = `PUT ${path}`;
    const fault = take(key);
    if (fault && !fault.applied) throw rejected(key, fault.status);
    apply(path, params);
    if (fault?.applied) throw rejected(key, fault.status);
    return null;
  };

  const post = async (path: string, body: Record<string, any>): Promise<any> => {
    calls.push({ method: 'POST', path, params: body });
    const key = `POST ${path}`;
    const fault = take(key);
    if (fault && !fault.applied) throw rejected(key, fault.status);
    if (path !== '/AttendanceOccurrences') throw new Error(`fake Rock cannot POST ${path}`);
    const id = nextId++;
    db.AttendanceOccurrences.push({ Id: id, GroupId: body.GroupId, LocationId: body.LocationId, ScheduleId: body.ScheduleId, OccurrenceDate: body.OccurrenceDate });
    if (fault?.applied) throw rejected(key, fault.status);
    return id;
  };

  return {
    put,
    post,
    calls,
    setFault,
    /** The calls to one endpoint, in order. */
    callsTo: (method: 'PUT' | 'POST', path: string) => calls.filter((c) => c.method === method && c.path === path),
    /** The write calls in the order they were sent, as `<METHOD> <path>`. */
    order: () => calls.map((c) => `${c.method} ${c.path}`),
  };
}
