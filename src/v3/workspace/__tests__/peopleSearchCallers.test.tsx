/** @jest-environment jsdom */
// Issue 403: the search behind these callers now answers by campus. Each passes a short, empty or
// full answer through as it came.
import { render } from '@testing-library/react';
import type { EditorServices } from '@/v3/editor/types';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { fixturePlan } from '../fixtures/data';
import { connectKeyRoleSource } from '../rolePicker/connected';

const mockSearch = jest.fn();
let mockServices: EditorServices | undefined;
jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: (...a: unknown[]) => mockSearch(...a) }));
jest.mock('@/v3/offline/OfflineWorkspace', () => ({
  OfflineWorkspace: ({ services }: { services: EditorServices }) => {
    mockServices = services;
    return null;
  },
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }), usePathname: () => '/services/2291' }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

const person = (id: number) => ({ id, name: `Test Person${id}`, firstName: 'Test', lastName: `Person${id}`, email: '' });
const ANSWERS: [string, ReturnType<typeof person>[]][] = [
  ['a campus-limited', [person(1), person(2)]],
  ['an empty', []],
  ['a full', Array.from({ length: 15 }, (_, i) => person(i + 1))],
];

function workspaceSearch(): NonNullable<EditorServices['searchPeople']> {
  mockServices = undefined;
  render(
    <ConnectedWorkspace
      plan={fixturePlan({ canEdit: true })}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
      identity={{ personId: 1, campus: 'MNL' }}
    />,
  );
  return mockServices!.searchPeople!;
}

beforeEach(() => jest.clearAllMocks());

describe.each(ANSWERS)('%s answer', (_label, answer) => {
  beforeEach(() => mockSearch.mockResolvedValue(answer));

  it("reaches the workspace's activity editor", async () => {
    await expect(workspaceSearch()('test')).resolves.toEqual(answer.map(({ id, name }) => ({ id, name })));
    expect(mockSearch.mock.calls).toEqual([['test']]);
  });

  it('reaches the key role picker', async () => {
    await expect(connectKeyRoleSource(2291).searchPeople('test')).resolves.toEqual(answer.map(({ name }) => name));
    expect(mockSearch.mock.calls).toEqual([['test']]);
  });
});
