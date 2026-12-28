import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelViewAccess: jest.fn() }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/rockDuplicateServiceRunsheet', () => ({ rockDuplicateServiceRunsheet: jest.fn() }));
jest.mock('@/server-actions/rockGetSongDetails', () => ({ rockGetSongDetails: jest.fn() }));
jest.mock('@/server-actions/rockDeleteServiceRunsheet', () => ({ rockDeleteServiceRunsheet: jest.fn() }));
jest.mock('../server/copyRows', () => ({ previewCopyRows: jest.fn(), applyCopyRows: jest.fn() }));

import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { connectServiceActions } from '../connected';
import { duplicateService } from '../server/duplicateService';
import { exportServicePdf } from '../server/exportServicePdf';
import { sourcePlan } from '../fixtures/data';

const mock = <T,>(fn: unknown) => fn as jest.Mock & T;

beforeEach(() => jest.resetAllMocks());

describe('exportServicePdf', () => {
  it('rejects a bad channel id or view before reading anything', async () => {
    for (const input of [
      { channelId: 0, view: 'all', includeKeyRoles: true },
      { channelId: 1.5, view: 'all', includeKeyRoles: true },
      { channelId: 5, view: 'everyone', includeKeyRoles: true },
      { channelId: 5, view: 'all', includeKeyRoles: 'yes' },
    ]) {
      expect(await exportServicePdf(input as never)).toEqual({ success: false, error: 'Invalid export request.' });
    }
    expect(getServicePlan).not.toHaveBeenCalled();
  });

  it('returns the read error when the caller cannot view the service', async () => {
    mock(getServicePlan).mockResolvedValue({ success: false, error: 'No access' });
    expect(await exportServicePdf({ channelId: 2291, view: 'all', includeKeyRoles: true })).toEqual({ success: false, error: 'No access' });
  });

  it('makes a PDF from the server-read plan, without preacher notes', async () => {
    mock(getServicePlan).mockResolvedValue({ success: true, plan: sourcePlan() });
    const result = await exportServicePdf({ channelId: 2291, view: 'lighting', includeKeyRoles: false });
    expect(getServicePlan).toHaveBeenCalledWith(2291);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.filename).toBe('mnl-sunday-service-december-13-2026-9am.pdf');
    const bytes = Buffer.from(result.base64, 'base64');
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.toString('latin1')).not.toContain('Rooted-part-3');
  });
});

describe('duplicateService', () => {
  const source = {
    success: true,
    data: {
      channelId: 2291,
      name: 'MNL Sunday Service // December 13, 2026 // 9AM',
      subtitle: 'Main Auditorium',
      columns: [{ key: 'DESCRIPTION', name: 'Detail' }],
      columnMetadata: { order: ['DESCRIPTION'] },
      items: [{ id: 1, order: 1, title: 'Huddle', attributeValues: { DESCRIPTION: 'x', PREACHERNOTES: 'SECRET', SIBLINGKEY: 'abc' } }],
    },
  };
  const NAME = 'MNL Sunday Service // December 20, 2026 // 11AM';

  beforeEach(() => {
    mock(requireV3ChannelViewAccess).mockResolvedValue({ allowed: true });
    mock(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [{ id: 2291, name: source.data.name, time: '9AM' }] });
    mock(rockGetRunsheetDetails).mockResolvedValue(source);
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: true, id: 2300 });
  });

  it('copies without preacher notes or the sibling key, with the new name and start time', async () => {
    expect(await duplicateService({ channelId: 2291, name: NAME })).toEqual({ success: true, channelId: 2300 });
    const [name, type, , items, columns, subtitle, startTime, metadata] = mock(rockDuplicateServiceRunsheet).mock.calls[0];
    expect([name, type, columns, subtitle, metadata]).toEqual([NAME, 13, source.data.columns, 'Main Auditorium', source.data.columnMetadata]);
    expect(startTime).toBe('10:00:00 AM') // runsheets start an hour before the service;
    expect(items[0].attributeValues).toEqual({ DESCRIPTION: 'x', SIBLINGKEY: '' });
    expect(JSON.stringify(items)).not.toContain('SECRET');
  });

  it.each([
    ['nothing stored, so 1 hour before', '9AM', '', '11AM', '10:00:00 AM'],
    ['2 hr 30 min before', '9AM', '6:30:00 AM', '11AM', '8:30:00 AM'],
    ['together with the event', '9AM', '9:00:00 AM', '6PM', '6:00:00 PM'],
    ['the evening before, onto a daytime event', '12:30AM', '11:00:00 PM', '9AM', '7:30:00 AM'],
    ['onto an event just after midnight', '9AM', '7:30:00 AM', '12:30AM', '11:00:00 PM'],
    ['after the event, as the classic editor allows', '9AM', '9:30:00 AM', '11AM', '11:30:00 AM'],
    ['13 hours before, as the classic editor allows', '8PM', '7:00:00 AM', '9PM', '8:00:00 AM'],
    // 9 PM would read as after a 10 AM event, and 1 AM as 22 hours before an 11 PM one.
    ['1 hour before when 13 hours cannot be told from a morning event', '8PM', '7:00:00 AM', '10AM', '9:00:00 AM'],
    ['1 hour before when 2 hours after would pass midnight', '9AM', '11:00:00 AM', '11PM', '10:00:00 PM'],
  ])('keeps the distance to the event: %s', async (_name, from, stored, to, expected) => {
    mock(rockGetRunsheetDetails).mockResolvedValue({
      ...source,
      data: { ...source.data, name: `MNL Sunday Service // December 13, 2026 // ${from}`, startTime: stored },
    });
    await duplicateService({ channelId: 2291, name: `MNL Sunday Service // December 20, 2026 // ${to}` });
    expect(mock(rockDuplicateServiceRunsheet).mock.calls[0][6]).toBe(expected);
  });

  it.each([
    ['the source has no time', 'MNL Planning', 'MNL Sunday Service // December 20, 2026 // 11AM', '10:00:00 AM'],
    ['the copy has no time', 'MNL Sunday Service // December 13, 2026 // 9AM', 'MNL Planning copy', '8:00:00 AM'],
  ])('starts as usual when %s, whatever is stored', async (_case, from, to, expected) => {
    mock(rockGetRunsheetDetails).mockResolvedValue({ ...source, data: { ...source.data, name: from, startTime: '6:00:00 AM' } });
    await duplicateService({ channelId: 2291, name: to });
    expect(mock(rockDuplicateServiceRunsheet).mock.calls[0][6]).toBe(expected);
  });

  it('refuses a read caller before checking an existing name', async () => {
    const caller = { personId: 1, personIds: [1] } as CallerSession;
    const result = await runAsCaller(caller, () => duplicateService({ channelId: 2291, name: source.data.name }));
    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    expect(requireV3ChannelViewAccess).toHaveBeenCalled();
    expect(rockGetAvailableRunsheetChannels).not.toHaveBeenCalled();
    expect(rockDuplicateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('refuses an existing name without writing', async () => {
    const result = await duplicateService({ channelId: 2291, name: source.data.name.toLowerCase() });
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('already exists') });
    expect(rockDuplicateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('fails closed when it cannot check for an existing name', async () => {
    mock(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: false, channels: [], error: 'down' });
    expect((await duplicateService({ channelId: 2291, name: NAME })).success).toBe(false);
    expect(rockDuplicateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('needs view access to the source and a valid input', async () => {
    mock(requireV3ChannelViewAccess).mockResolvedValue({ allowed: false, error: 'Not found' });
    expect(await duplicateService({ channelId: 2291, name: NAME })).toEqual({ success: false, error: 'Not found' });
    for (const input of [{ channelId: 0, name: NAME }, { channelId: 2291, name: '   ' }, { channelId: 2291, name: 'x'.repeat(201) }]) {
      expect((await duplicateService(input)).success).toBe(false);
    }
    expect(rockDuplicateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('does not report success when the new service was created but its activities did not all copy', async () => {
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: false, partial: true, id: 2300, error: 'The new service was created, but its activities did not all copy.' });
    expect(await duplicateService({ channelId: 2291, name: NAME })).toEqual({
      success: false,
      channelId: 2300,
      error: 'The new service was created, but its activities did not all copy.',
    });
  });

  it('passes the edit gate failure of the existing action through', async () => {
    mock(rockDuplicateServiceRunsheet).mockResolvedValue({ success: false, error: 'Unauthorized' });
    expect(await duplicateService({ channelId: 2291, name: NAME })).toEqual({ success: false, error: 'Unauthorized' });
  });
});

describe('connectServiceActions', () => {
  it.each([
    [7, 7],
    ['12', 12],
    ['abc', null],
    [0, null],
    [-4, null],
    ['s4', null],
  ])('loadSong(%p) asks Rock for song id %p', async (songId, expected) => {
    mock(rockGetSongDetails).mockResolvedValue({ success: true, song: null });
    await connectServiceActions().loadSong({ songId, title: 'Steadfast' });
    expect(rockGetSongDetails).toHaveBeenCalledWith({ songId: expected, title: 'Steadfast' });
  });

  it('maps channels to services and includes archived only when asked', async () => {
    mock(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [{ id: 1, name: 'A', time: '9AM' }] });
    const api = connectServiceActions();
    expect(await api.listServices()).toEqual({ success: true, services: [{ channelId: 1, name: 'A', time: '9AM' }] });
    expect(rockGetAvailableRunsheetChannels).toHaveBeenLastCalledWith(false);
    await api.listServices({ includeArchived: true });
    expect(rockGetAvailableRunsheetChannels).toHaveBeenLastCalledWith(true);
    mock(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: false, channels: [], error: 'x' });
    expect(await api.listServices()).toEqual({ success: false, error: 'x' });
  });
});
