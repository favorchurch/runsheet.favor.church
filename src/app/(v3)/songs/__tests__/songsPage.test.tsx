import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { requireV3User } from '@/v3/signin/gate';
import SongsPage from '../page';

jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/songs/SongsPageClient', () => ({ SongsPageClient: () => null }));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/services/services.css', () => ({}));
jest.mock('@/v3/songs/library.css', () => ({}));

const gate = jest.mocked(requireV3User);

describe('the Songs page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('asks a signed-out person to come back to Songs', async () => {
    await SongsPage();
    expect(gate).toHaveBeenCalledWith('/songs');
  });

  it('brings them back to the same view', async () => {
    await SongsPage({ searchParams: Promise.resolve({ key: 'G', song: '1004', theme: ['Joy', 'Hope'], from: undefined }) });
    expect(gate).toHaveBeenCalledWith('/songs?key=G&song=1004&theme=Joy&theme=Hope');
  });

  it('says whose read the page is, and a time from before the session was read', async () => {
    const user = { contact: { id: 4021 }, rolesMap: { viewer: ['MNL'] } } as unknown as Awaited<ReturnType<typeof requireV3User>>;
    let asked = 0;
    gate.mockImplementationOnce(async () => {
      asked = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return user;
    });
    const { stamp, readAt } = (await SongsPage()).props as { stamp: string; readAt: string };
    expect(stamp).toBe(viewerStamp(user));
    expect(stamp).toBeTruthy();
    expect(Date.parse(readAt)).toBeLessThanOrEqual(asked);
  });
});
