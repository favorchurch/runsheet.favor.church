/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, waitFor } from '@testing-library/react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { DraftHost } from '../cardsDraft/useCardsDraft';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { ACT, fixturePlan } from '../fixtures/data';

const mockListApplyTargets = jest.fn();
const mockGetServicePlan = jest.fn();
const mockSaveField = jest.fn();
let capturedDraft: DraftHost | undefined;

jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({ listApplyTargets: (...args: unknown[]) => mockListApplyTargets(...args) }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: (...args: unknown[]) => mockGetServicePlan(...args) }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: (...args: unknown[]) => mockSaveField(...args) }));
jest.mock('@/v3/offline/OfflineWorkspace', () => ({
  OfflineWorkspace: ({ draft }: { draft: DraftHost }) => {
    capturedDraft = draft;
    return null;
  },
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

function makePlan(channelId: number, opts?: { songKeysEnabled?: true; activities?: ServicePlan['activities'] }): ServicePlan {
  const base = fixturePlan({ canEdit: true, channelId });
  return { ...base, ...opts };
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedDraft = undefined;
});

it('matches sibling services unambiguously, updates cached key on save and conflict, and reports failures', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const target4pm = makePlan(2293, {
    songKeysEnabled: true,
    activities: [
      { ...source.activities[0], id: 901, songItemId: 555, songKeys: 'G', siblingKey: 'sib-1', fields: { ...source.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'G' } },
      { ...source.activities[0], id: 902, songItemId: 555, songKeys: 'D', siblingKey: 'sib-2', fields: { ...source.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'D' } },
    ],
  });
  const targetNoKeys = makePlan(2294, { songKeysEnabled: undefined });

  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [
      { channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' },
      { channelId: 2294, name: 'MNL Sunday // Dec 13 // 6PM', time: '6PM' },
    ],
  });
  mockGetServicePlan.mockImplementation(async (id: number) => ({
    success: true,
    plan: id === 2293 ? target4pm : targetNoKeys,
  }));

  render(
    <ConnectedWorkspace
      plan={source}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
      identity={{ personId: 1, campus: 'MNL' }}
    />,
  );

  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  const [target] = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs);
  expect(target).toEqual({ channelId: 2293, time: '4PM', itemId: 901, songItemId: 555, currentKeys: 'G' });

  // Conflict updates cached currentKeys to Rock's value ('A') for the next retry.
  mockSaveField.mockResolvedValueOnce({ status: 'conflict', itemId: 901, field: SONG_KEYS_FIELD_KEY, theirs: 'A', by: null });
  let res;
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(target, 'E');
  });
  expect(res).toEqual({ ok: false, error: 'Changed in 4PM by someone else.' });
  expect(mockSaveField).toHaveBeenLastCalledWith({
    channelId: 2293,
    itemId: 901,
    field: SONG_KEYS_FIELD_KEY,
    baseValue: 'G',
    value: 'E',
    songItemId: 555,
  });
  await waitFor(() => expect(capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0].currentKeys).toBe('A'));

  // Retry succeeds with the refreshed baseValue ('A').
  mockSaveField.mockResolvedValueOnce({ status: 'saved', itemId: 901, field: SONG_KEYS_FIELD_KEY, value: 'E', history: { recorded: false, reason: 'unchanged' } });
  const refreshed = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0];
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(refreshed, 'E');
  });
  expect(res).toEqual({ ok: true });
  expect(mockSaveField).toHaveBeenLastCalledWith({
    channelId: 2293,
    itemId: 901,
    field: SONG_KEYS_FIELD_KEY,
    baseValue: 'A',
    value: 'E',
    songItemId: 555,
  });

  // Failure returns server error string.
  mockSaveField.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Access denied.' });
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(refreshed, 'F');
  });
  expect(res).toEqual({ ok: false, error: 'Access denied.' });
});
