import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { rockGet } from '@/server-actions/internal/rockFetch';
import {
  rereadAttendance,
  rereadAttendanceOccurrence,
  rereadContentChannel,
  rereadContentChannelItem,
  rereadPerson,
} from './reread';

jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

const mockGet = jest.mocked(rockGet);

describe('reread helpers', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it.each<[string, (id: number) => Promise<unknown>, string]>([
    ['channel', (id) => rereadContentChannel(id), '/ContentChannels'],
    ['item', (id) => rereadContentChannelItem(id), '/ContentChannelItems'],
    ['attendance', (id) => rereadAttendance(id), '/Attendances'],
    ['occurrence', (id) => rereadAttendanceOccurrence(id), '/AttendanceOccurrences'],
    ['person', (id) => rereadPerson(id), '/People'],
  ])('reads %s from the list address with $filter=Id eq and uncached', async (_label, read, path) => {
    const record = { Id: 42, Name: 'Sample' };
    mockGet.mockResolvedValueOnce([record]);

    await expect(read(42)).resolves.toEqual(record);
    expect(mockGet).toHaveBeenCalledWith(path, { $filter: 'Id eq 42', $top: 1 }, true);
  });

  it('passes select and loadAttributes when requested, always keeping Id', async () => {
    mockGet.mockResolvedValueOnce([{ Id: 7, Title: 'Welcome' }]);

    await rereadContentChannelItem(7, { select: 'Title', loadAttributes: 'simple' });

    expect(mockGet).toHaveBeenCalledWith(
      '/ContentChannelItems',
      { $filter: 'Id eq 7', $top: 1, $select: 'Id,Title', loadAttributes: 'simple' },
      true,
    );
  });

  it('drops a whitespace-only select instead of sending an empty $select', async () => {
    mockGet.mockResolvedValueOnce([{ Id: 7, Title: 'Welcome' }]);

    await rereadContentChannel(7, { select: '   ,  ' });

    expect(mockGet).toHaveBeenCalledWith('/ContentChannels', { $filter: 'Id eq 7', $top: 1 }, true);
  });

  it.each([
    ['empty array', []],
    ['null', null],
    ['undefined', undefined],
    ['missing Id', [{}]],
    ['mismatched Id', [{ Id: 99 }]],
  ])('returns null for a missing record (%s)', async (_label, reply) => {
    mockGet.mockResolvedValueOnce(reply);

    await expect(rereadContentChannelItem(42)).resolves.toBeNull();
  });

  it('throws when the Rock read fails or returns an unexpected shape', async () => {
    mockGet.mockRejectedValueOnce(new Error('Rock unavailable'));
    await expect(rereadContentChannelItem(42)).rejects.toThrow('Rock unavailable');

    mockGet.mockResolvedValueOnce({ Id: 42 });
    await expect(rereadContentChannelItem(42)).rejects.toThrow(/Unexpected Rock response/);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '42' as unknown as number, '42 or true' as unknown as number])(
    'rejects invalid id %p before calling Rock',
    async (badId) => {
      await expect(rereadContentChannelItem(badId)).rejects.toThrow('positive whole number');
      expect(mockGet).not.toHaveBeenCalled();
    },
  );
});
