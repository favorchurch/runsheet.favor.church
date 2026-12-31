import { applySectionChange } from '@/server-actions/v3/plan/applySectionChange';
import { createServerBindings } from '../serverBindings';

/* Runsheet 255: the offline shell's actions send a section change once it is online again. Nothing real is called. */

jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/plan/applySectionChange', () => ({ applySectionChange: jest.fn(async () => ({ status: 'saved' })) }));

it('binds applySectionChange to the runsheet', async () => {
  const { actions } = createServerBindings({ channelId: 2291, columns: [], refresh: () => undefined });
  const change = { fields: [{ itemId: 1, field: 'SECTION', baseValue: null, value: 'none' }], requestKey: 'k1' };
  await actions.applySectionChange!(change);
  expect(applySectionChange).toHaveBeenCalledWith({ channelId: 2291, ...change });
});
