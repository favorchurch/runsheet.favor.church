/**
 * Two rules of usesFor and historyOf that need their own fixtures. The module is loaded inside the
 * tests, so that without it these tests fail one by one.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { globalEditor } from '@/lib/v3/services/testSessions';

type Use = { serviceId: number };
const rules = () =>
  jest.requireActual<{
    usesFor: (sources: unknown, viewer: unknown) => Map<number, Use[]>;
    historyOf: (uses: Use[], originalKey?: string) => { past: Use[]; coming: Use[]; last?: Use };
  }>('./usage');

const viewer = { session: globalEditor, growSchedules: [], now: new Date('2026-12-13T02:00:00Z') };

/** One song in one row of each channel. */
const sources = (channels: Array<{ Id: number; Name: string; ForeignId?: number | null }>) => ({
  songFieldId: 10,
  channels,
  rows: channels.map((channel) => ({ Id: 100 + channel.Id, ContentChannelId: channel.Id })),
  values: channels.map((channel) => ({ AttributeId: 10, EntityId: 100 + channel.Id, Value: '1' })),
});

const ids = (uses: Use[]) => uses.map((use) => use.serviceId);

describe('services of one day', () => {
  it('are ordered by their time, not by their id', () => {
    const { usesFor, historyOf } = rules();
    const uses = usesFor(
      sources([
        { Id: 1, Name: 'MNL Crowne // December 6, 2026 // 4PM' },
        { Id: 2, Name: 'MNL Crowne // December 6, 2026 // 9AM' },
        { Id: 3, Name: 'MNL Crowne // December 20, 2026 // 4PM' },
        { Id: 4, Name: 'MNL Crowne // December 20, 2026 // 9AM' },
      ]),
      viewer,
    ).get(1)!;
    const history = historyOf(uses);
    expect(ids(history.past)).toEqual([1, 2]);
    expect(history.last?.serviceId).toBe(1);
    expect(ids(history.coming)).toEqual([4, 3]);
  });
});

describe('a Global runsheet still being filled', () => {
  it.each([
    [123456, 0],
    [0, 1],
    [null, 1],
  ])('with fill token %s counts %i times', (ForeignId, count) => {
    const channel = { Id: 1, Name: 'Global // Night of Worship // December 6, 2026 // 7PM', ForeignId };
    expect(rules().usesFor(sources([channel]), viewer).get(1) ?? []).toHaveLength(count);
  });
});
