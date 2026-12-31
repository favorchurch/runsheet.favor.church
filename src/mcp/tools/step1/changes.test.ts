import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { v3GetChannelAwareness } from '@/server-actions/v3/store/awareness';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { readPlan } from '../plan';
import { changes } from './changes';

jest.mock('../plan', () => ({ readPlan: jest.fn() }));
jest.mock('@/server-actions/v3/store/awareness', () => ({ v3GetChannelAwareness: jest.fn() }));
jest.mock('@/server-actions/v3/store/changeLog', () => ({ v3GetChangeLog: jest.fn() }));

const entry = (revision: number, fieldKey: string, more: Partial<V3ChangeLogEntry> = {}): V3ChangeLogEntry => ({
  id: revision,
  channelId: 2291,
  revision,
  entryIndex: 0,
  actorPersonId: 2,
  actorDisplayName: 'Paolo Reyes',
  changedAt: '2026-12-12T23:48:00.000Z',
  itemId: null,
  fieldKey,
  beforeValue: null,
  afterValue: null,
  summary: 'Reset to template "Sunday Service".',
  ...more,
});
const LOG = [
  entry(6, 'reset-mark', { beforeValue: 'done', afterValue: '5' }),
  entry(5, 'reset-point'),
  entry(4, 'reset-mark', { beforeValue: 'void', afterValue: '3' }),
  entry(3, 'reset-point'),
  entry(2, 'activity', { summary: 'Created from template.' }),
];

it.each([
  ['someone who may edit', true],
  ['someone who may not', false],
])('tells %s of a reset, and not of one that was given up before it changed anything', async (_who, canEdit) => {
  jest.mocked(readPlan).mockResolvedValue({ plan: fixturePlan({ canEdit }) } as never);
  jest.mocked(v3GetChangeLog).mockResolvedValue({ success: true, available: true, currentRevision: 6, entries: LOG });
  jest.mocked(v3GetChannelAwareness).mockResolvedValue({
    success: true,
    available: true,
    awareness: { channelId: 2291, currentRevision: 6, activeUsers: [], seenMarker: { lastSeenRevision: 1 }, seenMarkers: [], hasUnseenChanges: true },
  } as never);
  const tool = changes as unknown as { run(input: object, context: object): Promise<{ data: { changes: Array<{ version: number }> } }> };
  const answer = await tool.run({ serviceId: 2291 }, { session: { personId: 7 } });
  expect(answer.data.changes.map(({ version }) => version)).toEqual([5, 2]);
});
