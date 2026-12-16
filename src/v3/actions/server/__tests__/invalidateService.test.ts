import { revalidatePath, revalidateTag } from 'next/cache';
import { rockDeleteServiceRunsheet } from '@/server-actions/rockDeleteServiceRunsheet';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockDelete, rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { duplicateService } from '../duplicateService';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockDelete: jest.fn() }));
jest.mock('@/server-actions/runsheetAuthorization', () => ({ assertRunsheetEditAccess: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelViewAccess: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/rockDuplicateServiceRunsheet', () => ({ rockDuplicateServiceRunsheet: jest.fn() }));

const mock = <T,>(fn: unknown) => fn as jest.Mock & T;

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** What a write must drop: the channel's plan tag, its pages, and the router cache of every list. */
function expectInvalidated(channelId: number) {
  expect(revalidateTag).toHaveBeenCalledWith(`v3-plan:${channelId}`);
  expect(revalidatePath).toHaveBeenCalledWith(`/services/${channelId}`);
  expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
}
const expectNotInvalidated = () => {
  expect(revalidateTag).not.toHaveBeenCalled();
  expect(revalidatePath).not.toHaveBeenCalled();
};

describe('delete service', () => {
  beforeEach(() => {
    mock(assertRunsheetEditAccess).mockResolvedValue({ allowed: true });
    mock(rockGet).mockResolvedValue([{ Id: 5 }]);
    mock(rockDelete).mockResolvedValue(undefined);
  });

  it('drops the plan tag and the router cache once the channel is deleted', async () => {
    expect(await rockDeleteServiceRunsheet(42)).toEqual({ success: true });
    expectInvalidated(42);
  });

  it('invalidates after the Rock delete, never before', async () => {
    mock(rockDelete).mockImplementation(async () => expect(revalidateTag).not.toHaveBeenCalled());
    await rockDeleteServiceRunsheet(42);
    expectInvalidated(42);
  });

  it('invalidates nothing when access is refused or the channel is already gone', async () => {
    mock(assertRunsheetEditAccess).mockResolvedValue({ allowed: false, error: 'No' });
    expect((await rockDeleteServiceRunsheet(42)).success).toBe(false);
    mock(assertRunsheetEditAccess).mockResolvedValue({ allowed: false, notFound: true });
    expect(await rockDeleteServiceRunsheet(42)).toEqual({ success: true });
    expectNotInvalidated();
  });

  it('invalidates nothing when Rock fails the delete', async () => {
    mock(rockDelete).mockRejectedValue(new Error('boom'));
    expect((await rockDeleteServiceRunsheet(42)).success).toBe(false);
    expectNotInvalidated();
  });

  it('still reports success when the caches cannot be invalidated', async () => {
    mock(revalidatePath).mockImplementation(() => {
      throw new Error('outside a request');
    });
    expect(await rockDeleteServiceRunsheet(42)).toEqual({ success: true });
  });
});

describe('duplicate service', () => {
  const NAME = 'MNL Sunday Service // December 20, 2026 // 11AM';
  beforeEach(() => {
    mock(requireV3ChannelViewAccess).mockResolvedValue({ allowed: true });
    mock(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [] });
    mock(rockGetRunsheetDetails).mockResolvedValue({
      success: true,
      data: { channelId: 2291, name: 'x', subtitle: '', columns: [], columnMetadata: {}, items: [] },
    });
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: true, id: 2300 });
  });

  it('drops the new channel plan tag and the router cache after a successful copy', async () => {
    expect(await duplicateService({ channelId: 2291, name: NAME })).toEqual({ success: true, channelId: 2300 });
    expectInvalidated(2300);
  });

  it('also invalidates a copy Rock created only in part, which the lists must show', async () => {
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: false, id: 2300, partial: true, error: 'half' });
    expect((await duplicateService({ channelId: 2291, name: NAME })).success).toBe(false);
    expectInvalidated(2300);
  });

  it('invalidates nothing when nothing was written', async () => {
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: false, error: 'no' });
    await duplicateService({ channelId: 2291, name: NAME });
    mock(requireV3ChannelViewAccess).mockResolvedValue({ allowed: false, error: 'Not found' });
    await duplicateService({ channelId: 2291, name: NAME });
    await duplicateService({ channelId: 2291, name: '' });
    expectNotInvalidated();
  });
});
