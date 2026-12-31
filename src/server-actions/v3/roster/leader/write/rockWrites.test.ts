import { describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { addPending, confirmAttendance, openOccurrence, removeAttendance, sendConfirmationRequest } from './rockWrites';

jest.mock('@/server-actions/internal/rockFetch', () => ({ rockPost: jest.fn(), rockPut: jest.fn() }));

describe('the leader roster writes for a caller in the read lane', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['add', () => addPending(1, 2)],
    ['send', () => sendConfirmationRequest(3)],
    ['confirm', () => confirmAttendance(3)],
    ['remove', () => removeAttendance(3)],
    ['open a slot', () => openOccurrence({ groupId: 1, locationId: 2, scheduleId: 3, date: '2026-12-06' })],
  ])('refuses to %s before any request', async (_case, write) => {
    await expect(runAsCaller({ personId: 1, personIds: [1] } as CallerSession, write)).rejects.toThrow(
      'Rock writes are not available on this path.',
    );
    expect(rockPut).not.toHaveBeenCalled();
    expect(rockPost).not.toHaveBeenCalled();
  });
});
