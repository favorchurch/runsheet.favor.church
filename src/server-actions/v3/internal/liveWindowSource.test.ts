import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { readLiveWindow, serviceWindowFromTimingRows } from './liveWindowSource';

jest.mock('server-only', () => ({}));
jest.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGetPublic: jest.fn() }));

const name = 'MNL Crowne // December 20, 2026 // 10AM';
const rock = jest.mocked(rockGetPublic);

it('derives the same start and end without loading roster, notes, people, or a full plan', async () => {
  const access = { allowed: true, channelName: name, canEdit: true, session: {} as never, actor: { personId: 1, displayName: 'Demo' } } as const;
  rock.mockResolvedValueOnce({ Name: name, ForeignKey: '9:30:00 AM', ContentChannelTypeId: 13 });
  rock.mockResolvedValueOnce([
    { Id: 1, Title: 'Welcome', AttributeValues: { DURATION: { Value: '15' } } },
    { Id: 2, Title: 'Fall back title', AttributeValues: { ACTIVITYTITLE: { Value: 'Roster: Captain' }, DURATION: { Value: '60' } } },
    { Id: 3, Title: 'Song', AttributeValues: { DURATION: { Value: '5.5' } } },
    { Id: 4, Title: 'Closing', AttributeValues: { DURATION: { Value: '-8' } } },
  ]);
  expect(await readLiveWindow(42, 'MNL', access)).toEqual({ start: 570, end: 590.5 });
  expect(rock.mock.calls.map(([path]) => path)).toEqual(['/ContentChannels/42', '/ContentChannelItems']);
});

it('does not give empty sheets a running period', () => {
  expect(serviceWindowFromTimingRows({ Name: name }, [])).toEqual({ start: 540, end: 540 });
});
