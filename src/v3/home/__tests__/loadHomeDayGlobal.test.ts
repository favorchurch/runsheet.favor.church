/** Issue 543 C: the loader reads a Global card's rundown on the campus clock. */
import { buildServiceRow } from '@/lib/v3/services/serviceList';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';
import { listServices } from '@/server-actions/v3/services/listServices';
import { loadHomeDay } from '../loadHomeDay';

jest.mock('@/server-actions/v3/services/listServices', () => ({ listServices: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelViewAccess: jest.fn() }));
jest.mock('@/server-actions/v3/internal/planCache', () => ({ readSharedPlanDetails: jest.fn() }));
jest.mock('@/lib/v3/plan/planModel', () => ({ buildServicePlan: jest.fn() }));
jest.mock('@/lib/serverLog', () => ({ serverLog: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }) }));

const TITLE = 'Global Prayer Night // January 20, 2027 // 6PM';

it('gives a Brisbane Global card its own times and names no campus on it', async () => {
  const row = buildServiceRow({
    id: 7,
    title: TITLE,
    canEdit: false,
    session: null,
    growSchedules: [],
    now: new Date('2027-01-18T09:00:00+08:00'),
    clockCampus: 'BNE',
  });
  jest.mocked(listServices).mockResolvedValue({ ok: true, groups: [{ key: 'week', label: 'This week', services: [row] }], campuses: ['BNE'], canPlan: false });
  jest.mocked(requireV3ChannelViewAccess).mockResolvedValue({ allowed: true, canEdit: false } as never);
  jest.mocked(readSharedPlanDetails).mockResolvedValue({ details: { name: TITLE, startTime: '' }, loadedAt: '' } as never);
  jest.mocked(buildServicePlan).mockReturnValue({
    activities: [{ id: 1, titleText: 'Welcome', plannedStartMinutes: 18 * 60 }],
  } as unknown as ServicePlan);

  const day = await loadHomeDay({ campus: 'BNE', campusName: 'Brisbane', today: '2027-01-18', assignments: Promise.resolve([]) });

  expect(day).toMatchObject({
    state: 'ready',
    date: '2027-01-20',
    meta: ['Brisbane', '1 service'],
    cards: [{ heading: '8PM', meta: 'Global Prayer Night', global: { manila: '6PM MNL' }, rundown: { cues: [{ time: '8:00' }] } }],
  });
});

it('shows a Global event with no runsheet on its date, and reads no runsheet for it (issue 625)', async () => {
  jest.mocked(requireV3ChannelViewAccess).mockClear();
  const row = buildServiceRow({ id: -9, title: TITLE, canEdit: true, session: null, growSchedules: [], now: new Date('2027-01-18T09:00:00+08:00'), clockCampus: 'MNL' });
  const awaiting = [{ ...row, awaiting: { kind: 'global' as const, scheduleId: 9, manilaDate: '2027-01-20', manilaTime24: '18:00:00' } }];
  jest.mocked(listServices).mockResolvedValue({ ok: true, groups: [], awaiting, campuses: ['MNL'], canPlan: false });

  const day = await loadHomeDay({ campus: 'MNL', campusName: 'Manila', today: '2027-01-18', assignments: Promise.resolve([]) });

  expect(day).toMatchObject({ state: 'ready', date: '2027-01-20', cards: [{ heading: '6PM', href: null, rundown: { state: 'awaiting' }, global: {} }] });
  expect(requireV3ChannelViewAccess).not.toHaveBeenCalled();
});
