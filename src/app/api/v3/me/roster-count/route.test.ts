/**
 * @jest-environment node
 */
import { getRosterCount } from '@/server-actions/v3/roster/rosterActions';
import { NO_PERSON, READ_FAILED, SIGNED_OUT } from '@/v3/roster/responseMessages';
import { GET } from './route';

jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ getRosterCount: jest.fn() }));
const mockCount = jest.mocked(getRosterCount);

it('answers with the number and whose it is, never kept by a browser or proxy', async () => {
  mockCount.mockResolvedValue({ success: true, personId: 7, count: 3, readAt: '2026-12-30T01:00:00.000Z' });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  await expect(response.json()).resolves.toEqual({ personId: 7, count: 3, readAt: '2026-12-30T01:00:00.000Z' });
});

it.each([[SIGNED_OUT, 401], [NO_PERSON, 403], [READ_FAILED, 502]])('answers "%s" with %i and no body', async (error, status) => {
  mockCount.mockResolvedValue({ success: false, error });
  const response = await GET();
  expect(response.status).toBe(status);
  await expect(response.text()).resolves.toBe('');
});
