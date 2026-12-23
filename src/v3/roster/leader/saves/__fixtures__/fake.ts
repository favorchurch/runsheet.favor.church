import type { LeaderWriteData, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { fixtureGrid, personIdOf, PRODUCTION } from '../../fixtureData';
import { placeOf, subjectOf } from '../../edit/editModel';
import type { Change } from '../../edit/editTypes';
import type { SaveServices } from '../saveQueue';

export const DAY = '2026-12-20';
export const grid = () => fixtureGrid(PRODUCTION);

export function at(position: string, time = '09:00') {
  const g = grid();
  const occurrence = g.occurrences.find((o) => o.date === DAY && o.startTime === time)!;
  const found = g.positions.find((p) => p.name === position)!;
  const occupants = occurrence.cells.find((c) => c.locationId === found.locationId)!.occupants;
  return { place: placeOf(found, occurrence), occupants };
}

export const person = (index: number, name: string) => ({ personId: personIdOf(index), name });
export const BEA = person(0, 'Bea Villanueva');
export const MIGS = person(6, 'Migs Fernandez');
export const ANA = person(5, 'Ana Lopez');

export const add = (who: { personId: number; name: string }, position: string, time?: string): Change => ({
  action: 'assign',
  person: who,
  to: at(position, time).place,
  others: 0,
});

/** Removes the first person in Camera 1 at 9:00: Jun. */
export function removeJun(): Change {
  const { place, occupants } = at('Camera 1');
  return { action: 'remove', subject: subjectOf(occupants[0]), at: place };
}

export const saved = (action: LeaderWriteData['action'] = 'assign', attendanceId = 5001): LeaderWriteResult<LeaderWriteData> =>
  ({ ok: true, replayed: false, data: { action, attendanceId, personId: 1, status: 'needs-response', confirmation: 'sent' } }) as never;

export interface Sent {
  way: 'action' | 'away';
  action: string;
  id: string;
  personId?: number;
  override?: boolean;
  follows?: boolean;
}

/** Writes that record what was sent, by which way, and answer when told to. */
export function fakeServices({ away = false }: { away?: boolean } = {}) {
  const sent: Sent[] = [];
  const waiting: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  const note = (way: Sent['way'], action: string, request: any, follows?: boolean) =>
    sent.push({
      way,
      action,
      id: request.clientRequestId,
      ...(request.personId === undefined ? {} : { personId: request.personId }),
      ...(request.overrideConflicts ? { override: true } : {}),
      ...(follows ? { follows: true } : {}),
    });
  const write = (action: string) =>
    jest.fn((request: object) => {
      note('action', action, request);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    });
  const services = {
    grid: jest.fn(async () => ({ ok: true, data: grid() })),
    assign: write('assign'),
    remove: write('remove'),
    move: write('move'),
    resend: write('resend'),
    markAccepted: write('mark-accepted'),
    ...(away
      ? {
          sendAway: jest.fn(async (changes: { action: string; request: object; follows?: boolean }[]) => {
            for (const change of changes) note('away', change.action, change.request, change.follows);
            return changes.map((c) => saved(c.action as LeaderWriteData['action']));
          }),
        }
      : {}),
  };
  return {
    services: services as unknown as SaveServices & typeof services,
    sent,
    /** Answers the oldest write still waiting. */
    async answer(result: unknown = saved()) {
      waiting.shift()!.resolve(result);
      await flush();
    },
    async lose() {
      waiting.shift()!.reject(new Error('network'));
      await flush();
    },
  };
}

export async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
