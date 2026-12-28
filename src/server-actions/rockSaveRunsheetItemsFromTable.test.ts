import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const acquire = jest.fn<(channelId: number, itemId: number, field: string) => Promise<any>>();
const bulkSave = jest.fn<(...args: any[]) => Promise<any>>();
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: (...args: [number, number, string]) => acquire(...args) }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: (...args: any[]) => bulkSave(...args) }));

import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import { classicSaveLockCells } from '@/lib/v3/plan/classicSaveLocks';
import { rockSaveRunsheetItemsFromTable } from './rockSaveRunsheetItemsFromTable';

const row = (id: number | string, changedKeys?: string[], extra: Record<string, unknown> = {}) =>
  ({ id, title: 'T', order: 0, duration: 0, attributeValues: {}, changedKeys, ...extra }) as any;

function lockFactory() {
  const releases: Array<jest.Mock<() => Promise<void>>> = [];
  acquire.mockImplementation(async () => {
    const release = jest.fn<() => Promise<void>>(async () => {});
    releases.push(release);
    return Object.assign(release, { renew: async () => true });
  });
  return releases;
}

beforeEach(() => {
  acquire.mockReset();
  bulkSave.mockReset();
  bulkSave.mockResolvedValue({ success: true, results: [] });
});

describe('classicSaveLockCells', () => {
  it('names changed cells the way V3 does, sorted, skipping new rows and order or time', () => {
    const cells = classicSaveLockCells([
      row(7, ['title', 'AUDIO', 'order', 'startDateTime']),
      row(3, ['duration', 'songItemId']),
      row('tmp-1', ['AUDIO']),
      row(9, ['AUDIO'], { isNew: true }),
    ]);
    expect(cells).toEqual([
      { itemId: 3, field: 'DURATION' },
      { itemId: 3, field: 'SONGITEMID' },
      { itemId: 7, field: 'ACTIVITYTITLE' },
      { itemId: 7, field: 'AUDIO' },
    ]);
  });

  it('locks every column for a row that sends no changedKeys', () => {
    const fields = classicSaveLockCells([row(5)], ['AUDIO', 'VIDEO']).map((c) => c.field);
    expect(fields).toEqual(['ACTIVITYTITLE', 'AUDIO', 'DURATION', 'SONGITEMID', 'VIDEO']);
  });
});

describe('rockSaveRunsheetItemsFromTable', () => {
  it('takes the V3 cell lock for each changed cell, saves, then releases them all', async () => {
    const releases = lockFactory();
    const result = await rockSaveRunsheetItemsFromTable(12, [row(7, ['title', 'AUDIO'])], []);
    expect(result.success).toBe(true);
    expect(acquire.mock.calls).toEqual([[12, 7, 'ACTIVITYTITLE'], [12, 7, 'AUDIO']]);
    expect(bulkSave).toHaveBeenCalledTimes(1);
    expect(typeof bulkSave.mock.calls[0][7]).toBe('function');
    expect(releases).toHaveLength(2);
    releases.forEach((release) => expect(release).toHaveBeenCalledTimes(1));
  });

  it('writes nothing and releases what it holds when a cell is being saved by V3', async () => {
    const releases: Array<jest.Mock<() => Promise<void>>> = [];
    acquire.mockImplementation(async (_c, _i, field) => {
      if (field === 'AUDIO') return null;
      const release = jest.fn<() => Promise<void>>(async () => {});
      releases.push(release);
      return Object.assign(release, { renew: async () => true });
    });
    const result = await rockSaveRunsheetItemsFromTable(12, [row(7, ['title', 'AUDIO'])], []);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/saving the same cell/);
    expect(bulkSave).not.toHaveBeenCalled();
    expect(releases).toHaveLength(1);
    expect(releases[0]).toHaveBeenCalledTimes(1);
  });

  it('releases the locks when the save throws', async () => {
    const releases = lockFactory();
    bulkSave.mockRejectedValue(new Error('boom'));
    await expect(rockSaveRunsheetItemsFromTable(12, [row(7, ['AUDIO'])], [])).rejects.toThrow('boom');
    expect(releases[0]).toHaveBeenCalledTimes(1);
  });

  it('takes no locks for a save of new rows only', async () => {
    lockFactory();
    await rockSaveRunsheetItemsFromTable(12, [row('tmp-1', ['AUDIO'])], []);
    expect(acquire).not.toHaveBeenCalled();
    expect(bulkSave).toHaveBeenCalledTimes(1);
  });
});

describe('a caller who may not write', () => {
  it('is refused before any cell lock is asked for or the save runs', async () => {
    const result = await runAsCaller({ personId: 42, personIds: [42] } as never, () =>
      rockSaveRunsheetItemsFromTable(12, [row(7, ['title', 'AUDIO'])], []),
    );
    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(acquire).not.toHaveBeenCalled();
    expect(bulkSave).not.toHaveBeenCalled();
  });
});
