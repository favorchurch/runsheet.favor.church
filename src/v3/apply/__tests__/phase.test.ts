import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { serverApplyClient } from '../client';

/* Issue 308: the Live or Ended word beside a service, by its campus clock. */

jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));

const TARGET = { channelId: 2292, name: 'MNL Sunday Service // December 13, 2026 // 9AM', time: '9AM' };
/** A time of day in Manila on the service's date. */
const at = (time: string) => jest.useFakeTimers().setSystemTime(new Date(`2026-12-13T${time}:00+08:00`));

beforeEach(() => jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan: fixturePlan({ canEdit: true }) }));
afterEach(() => jest.useRealTimers());

it.each([
  ['06:00', null],
  ['09:00', 'Live'],
  ['23:00', 'Ended'],
])('at %s says %s', async (time, word) => {
  at(time);
  await expect(serverApplyClient.phase(TARGET)).resolves.toBe(word);
});

it.each([
  ['2026-12-12T22:59', null],
  ['2026-12-12T23:30', 'Live'],
])('counts a prep start on the evening before: at %s says %s', async (time, word) => {
  // A 12:30 AM event whose first row is timed 11 PM, which is the evening before its date.
  const plan = fixturePlan({ canEdit: true });
  const shift = 23 * 60 - plan.activities[0].plannedStartMinutes;
  jest.mocked(getServicePlan).mockResolvedValue({
    success: true,
    plan: {
      ...plan,
      serviceStartMinutes: 23 * 60,
      activities: plan.activities.map((a) => ({ ...a, plannedStartMinutes: a.plannedStartMinutes + shift })),
    },
  });
  jest.useFakeTimers().setSystemTime(new Date(`${time}:00+08:00`));
  await expect(serverApplyClient.phase({ ...TARGET, name: 'MNL Sunday Service // December 13, 2026 // 12:30AM' })).resolves.toBe(word);
});

it('says nothing when the service cannot be read', async () => {
  jest.mocked(getServicePlan).mockResolvedValue({ success: false, error: 'no' });
  at('09:00');
  await expect(serverApplyClient.phase(TARGET)).resolves.toBeNull();
});
