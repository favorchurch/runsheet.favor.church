import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { postgrestRequest } from './postgrestClient';
import { fetchChannelsCurrentRevisions, fetchPersonSeenMarkers } from './storeRepository';

jest.mock('server-only', () => ({}));
jest.mock('./postgrestClient', () => ({ postgrestRequest: jest.fn() }));

const request = jest.mocked(postgrestRequest);
const CONFIG = { url: 'https://store.test', key: 'k', tablePrefix: 'rv3_' } as never;

beforeEach(() => {
  request.mockReset();
});

describe('batched change reads for Home', () => {
  it('reads every channel revision in one request; a channel with no row is absent', async () => {
    request.mockResolvedValue([
      { channel_id: 4101, current_revision: '7', updated_at: '' },
      { channel_id: 4103, current_revision: 2, updated_at: '' },
    ] as never);
    const revisions = await fetchChannelsCurrentRevisions(CONFIG, [4101, 4102, 4103]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'GET', query: { channel_id: 'in.(4101,4102,4103)' } });
    expect([...revisions]).toEqual([[4101, 7], [4103, 2]]);
  });

  it("reads only the asking person's seen markers, in one request", async () => {
    request.mockResolvedValue([
      { channel_id: 4101, person_id: 7, display_name: 'Bea', last_seen_revision: '3', seen_at: '' },
    ] as never);
    const markers = await fetchPersonSeenMarkers(CONFIG, [4101, 4102], 7);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'GET', query: { channel_id: 'in.(4101,4102)', person_id: 'eq.7' } });
    expect(markers.get(4101)?.lastSeenRevision).toBe(3);
    expect(markers.has(4102)).toBe(false);
  });

  it('asks the store nothing for an empty list', async () => {
    expect((await fetchChannelsCurrentRevisions(CONFIG, [])).size).toBe(0);
    expect((await fetchPersonSeenMarkers(CONFIG, [], 7)).size).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });
});
