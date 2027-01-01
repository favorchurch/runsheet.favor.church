import { createServiceRunsheetInternal } from '../internal/createServiceRunsheet';
import { rockGetRunsheetDetails } from '../rockGetRunsheetDetails';
import { rockBulkSaveRunsheetItems } from '../rockBulkSaveRunsheetItems';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn(async () => ({})) }));
jest.mock('@/server-actions/runsheetAuthorization', () => ({ assertRunsheetEditAccess: jest.fn(async () => ({ allowed: true })) }));
jest.mock('@/lib/runsheetChannelAccess', () => ({ canEditRunsheetChannel: () => true, canViewRunsheetChannel: () => true }));
jest.mock('@/server-actions/v3/plan/callerRefusal', () => ({ callerRefusal: () => null }));
jest.mock('@/server-actions/rockEnsureRunsheetTemplate', () => ({ rockEnsureRunsheetTemplate: jest.fn(async () => ({ success: true, id: 99 })) }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn(async () => ({ success: true, data: { items: [
  { id: '1', title: 'Worship', attributeValues: { SONGKEYS: 'capo 2' } },
  { id: '2', title: 'Welcome', attributeValues: { SONGKEYS: 'E' } },
], columns: [] } })) }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn(async () => ({ success: true })) }));
jest.mock('@/server-actions/rockGetRosterAssignments', () => ({ rockGetRosterAssignments: jest.fn(async () => ({})) }));
jest.mock('@/server-actions/internal/eventChannelCreate', () => ({ postRunsheetChannel: jest.fn(async () => ({ id: 100 })), withEventFill: async (_identity: unknown, _id: number, fill: () => unknown) => fill() }));

test('keeps template activities and skips only an invalid key', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const result = await createServiceRunsheetInternal('Service [MNL]', 13);
  expect(result.success).toBe(true);
  const items = jest.mocked(rockBulkSaveRunsheetItems).mock.calls[0][1];
  expect(items).toHaveLength(2);
  expect(items[0].attributeValues?.SONGKEYS).toBeUndefined();
  expect(items[1].attributeValues?.SONGKEYS).toBe('E');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Worship'));
  expect(rockGetRunsheetDetails).toHaveBeenCalled();
  warn.mockRestore();
});
