/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DRAFT_ID_PATTERN } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { DEVICE_TURN_KEY, holdDevice } from '@/v3/offline/deviceTurn';
import { OtherServiceKeyOffer } from '@/v3/songs/key/OtherServiceKeyOffer';
import type { DraftHost } from '../cardsDraft/useCardsDraft';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { ACT, fixturePlan } from '../fixtures/data';

const mockListApplyTargets = jest.fn();
const mockGetServicePlan = jest.fn();
const mockSaveDraft = jest.fn();
let capturedDraft: DraftHost | undefined;
let offerKeys: string | null = null;

jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({ listApplyTargets: (...args: unknown[]) => mockListApplyTargets(...args) }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: (...args: unknown[]) => mockGetServicePlan(...args) }));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: (...args: unknown[]) => mockSaveDraft(...args) }));
jest.mock('@/v3/offline/OfflineWorkspace', () => ({
  OfflineWorkspace: ({ draft }: { draft: DraftHost }) => {
    capturedDraft = draft;
    if (!offerKeys || !draft.otherServiceKeyTargets || !draft.applyKeyToOtherService) return null;
    return (
      <OtherServiceKeyOffer
        targets={draft.otherServiceKeyTargets(555, ACT.fastSongs)}
        keys={offerKeys}
        onApply={draft.applyKeyToOtherService}
      />
    );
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

function renderWorkspace(source: ServicePlan) {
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
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedDraft = undefined;
  offerKeys = null;
});

it('K2: does NOT read other services on page open; loads lazily when onKeySet runs', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  mockListApplyTargets.mockResolvedValue({ success: true, targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }] });
  mockGetServicePlan.mockResolvedValue({
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [{ ...source.activities[0], id: 901, songItemId: 555, songKeys: 'G', siblingKey: 'sib-1', fields: { ...source.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'G' } }],
    }),
  });

  renderWorkspace(source);
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockListApplyTargets).not.toHaveBeenCalled();
  expect(mockGetServicePlan).not.toHaveBeenCalled();
  expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toEqual([]);

  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  expect(mockListApplyTargets).toHaveBeenCalledTimes(1);
  expect(mockGetServicePlan).toHaveBeenCalledTimes(1);
});

it('K1: moves a title key out in ONE saveDraft call for the other service while keeping other notes, and reports refusals', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  const target4pm = makePlan(2293, {
    songKeysEnabled: true,
    activities: [
      {
        ...baseRow,
        id: 901,
        title: '<p>Way Maker (Reprise) (Bb-B)</p>',
        titleText: 'Way Maker (Reprise) (Bb-B)',
        songItemId: 555,
        songKeys: undefined,
        siblingKey: 'sib-1',
        fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Way Maker (Reprise) (Bb-B)</p>', SONGITEMID: '555', SONGKEYS: '' },
      },
      {
        ...baseRow,
        id: 902,
        title: '<p>Way Maker</p>',
        titleText: 'Way Maker',
        songItemId: 555,
        songKeys: 'D',
        siblingKey: 'sib-2',
        fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Way Maker</p>', SONGITEMID: '555', SONGKEYS: 'D' },
      },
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

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  const [target] = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs);
  expect(target).toEqual({ channelId: 2293, time: '4PM', itemId: 901, songItemId: 555, currentKeys: 'Bb-B' });

  // Refused save reports error and does NOT mark it as set.
  mockSaveDraft.mockResolvedValueOnce({ status: 'failed', reason: 'unauthorized', error: 'No edit access for 4PM.' });
  let res;
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(target, 'E');
  });
  expect(res).toEqual({ ok: false, error: 'No edit access for 4PM.' });
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(mockSaveDraft.mock.calls[0][0]).toMatchObject({
    channelId: 2293,
    baseOrder: [901, 902],
    fields: [
      { itemId: 901, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: 'E', songItemId: 555 },
      { itemId: 901, field: TITLE_FIELD_KEY, baseValue: '<p>Way Maker (Reprise) (Bb-B)</p>', value: '<p>Way Maker (Reprise)</p>' },
    ],
    newRows: [],
    groups: [],
    moves: [],
    deletes: [],
  });
  expect(capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0].currentKeys).toBe('Bb-B');

  // Conflict updates cached base values for retry and names the conflicted field.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'review',
    items: [],
    newIds: {},
    changes: [],
    conflicts: [{ target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, itemId: 901, kind: 'value', field: SONG_KEYS_FIELD_KEY, yours: 'E', theirs: 'A', by: null }],
    history: { recorded: false, reason: 'unchanged' },
  });
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(target, 'E');
  });
  expect(res).toEqual({ ok: false, error: 'Key changed in 4PM by someone else.' });
  await waitFor(() => expect(capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0].currentKeys).toBe('A'));

  // Partial refusal on title still fails loudly and does not mark key as saved.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked in 4PM.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  const afterConflict = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0];
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(afterConflict, 'E');
  });
  expect(res).toEqual({ ok: false, error: 'Title locked in 4PM.' });

  // Clean save succeeds when both items are stored.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'stored' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  const ready = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0];
  await act(async () => {
    res = await capturedDraft!.applyKeyToOtherService!(ready, 'F');
  });
  expect(res).toEqual({ ok: true });
});

it('K3: sends a distinct valid saveKey on every tap and across mounts', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const target4pm = makePlan(2293, {
    songKeysEnabled: true,
    activities: [{ ...source.activities[0], id: 901, songItemId: 555, songKeys: 'G', siblingKey: 'sib-1', fields: { ...source.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'G' } }],
  });
  mockListApplyTargets.mockResolvedValue({ success: true, targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }] });
  mockGetServicePlan.mockResolvedValue({ success: true, plan: target4pm });
  mockSaveDraft.mockImplementation(async (input) => ({
    status: 'saved',
    items: input.fields.map((f: { itemId: number; field: string }) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  }));

  const first = render(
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
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  const target1 = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0];
  await act(async () => {
    await capturedDraft!.applyKeyToOtherService!(target1, 'E');
    await capturedDraft!.applyKeyToOtherService!(target1, 'E');
  });
  first.unmount();

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  const target2 = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs)[0];
  await act(async () => {
    await capturedDraft!.applyKeyToOtherService!(target2, 'E');
  });

  const keys = mockSaveDraft.mock.calls.map((call) => call[0].saveKey);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(3);
  for (const key of keys) expect(key).toMatch(DRAFT_ID_PATTERN);
});

it('K4: clears otherLoadStarted when listApplyTargets or getServicePlan fails so the next key set retries', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const target4pm = makePlan(2293, {
    songKeysEnabled: true,
    activities: [{ ...source.activities[0], id: 901, songItemId: 555, songKeys: 'G', siblingKey: 'sib-1', fields: { ...source.activities[0].fields, SONGITEMID: '555', SONGKEYS: 'G' } }],
  });

  // 1st attempt: listApplyTargets fails.
  mockListApplyTargets.mockResolvedValueOnce({ success: false, error: 'Temporarily down.' });
  // 2nd attempt: listApplyTargets succeeds, getServicePlan fails.
  mockListApplyTargets.mockResolvedValueOnce({ success: true, targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }] });
  mockGetServicePlan.mockResolvedValueOnce({ success: false, error: 'Could not read 4PM.' });
  // 3rd attempt: both succeed.
  mockListApplyTargets.mockResolvedValueOnce({ success: true, targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }] });
  mockGetServicePlan.mockResolvedValueOnce({ success: true, plan: target4pm });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(mockListApplyTargets).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toEqual([]);

  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(mockGetServicePlan).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toEqual([]);

  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
  expect(mockListApplyTargets).toHaveBeenCalledTimes(3);
  expect(mockGetServicePlan).toHaveBeenCalledTimes(2);
});

it('F3: derives currentKeys from stored key or title key, keeping baseValue raw for conflict checks', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [
      { channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' },
      { channelId: 2294, name: 'MNL Sunday // Dec 13 // 6PM', time: '6PM' },
    ],
  });
  mockGetServicePlan.mockImplementation(async (id: number) => ({
    success: true,
    plan:
      id === 2293
        ? makePlan(2293, {
            songKeysEnabled: true,
            activities: [{ ...baseRow, id: 901, title: '<p>Way Maker (D)</p>', titleText: 'Way Maker (D)', songItemId: 555, songKeys: undefined, siblingKey: 'sib-1', fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Way Maker (D)</p>', SONGITEMID: '555', SONGKEYS: '' } }],
          })
        : makePlan(2294, {
            songKeysEnabled: true,
            activities: [{ ...baseRow, id: 902, title: '<p>Way Maker</p>', titleText: 'Way Maker', songItemId: 555, songKeys: 'D', siblingKey: 'sib-1', fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Way Maker</p>', SONGITEMID: '555', SONGKEYS: 'D' } }],
          }),
  }));
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'stored' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(2));
  const targets = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs);
  expect(targets.find((t) => t.channelId === 2293)?.currentKeys).toBe('D');
  expect(targets.find((t) => t.channelId === 2294)?.currentKeys).toBe('D');

  // Applying E to the title-key service sends raw baseValue '' for SONGKEYS (not 'D').
  await act(async () => {
    await capturedDraft!.applyKeyToOtherService!(targets.find((t) => t.channelId === 2293)!, 'E');
  });
  expect(mockSaveDraft.mock.calls[0][0].fields).toEqual([
    expect.objectContaining({ itemId: 901, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: 'E', songItemId: 555 }),
    expect.objectContaining({ itemId: 901, field: TITLE_FIELD_KEY, baseValue: '<p>Way Maker (D)</p>', value: '<p>Way Maker</p>' }),
  ]);
});

it('R1: partial failure (key stored, title refused) keeps error visible as "Also set for 4PM" without "now Bb", retries title write, then shows "Set for 4PM"', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }],
  });
  mockGetServicePlan.mockResolvedValue({
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: '<p>Song (G)</p>',
          titleText: 'Song (G)',
          songItemId: 555,
          songKeys: undefined,
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Song (G)</p>', SONGITEMID: '555', SONGKEYS: '' },
        },
      ],
    }),
  });

  // 1st tap: key stored, title refused (partial).
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  // 2nd tap: retries both (remembered title write with current baseValue), succeeds.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'stored' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  const firstBtn = await screen.findByRole('button', { name: 'Also set for 4PM, now G' });
  fireEvent.click(firstBtn);

  // Partial failure must keep the error message and button visible WITHOUT "now Bb".
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));
  const retryBtn = screen.getByRole('button', { name: 'Also set for 4PM' });
  expect(retryBtn).toBeInTheDocument();

  // Retry sends the remembered title write with its current base value (Rock holds Bb from the partial save).
  mockGetServicePlan.mockResolvedValueOnce({
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: '<p>Song (G)</p>',
          titleText: 'Song (G)',
          songItemId: 555,
          songKeys: 'Bb',
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Song (G)</p>', SONGITEMID: '555', SONGKEYS: 'Bb' },
        },
      ],
    }),
  });
  fireEvent.click(retryBtn);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft.mock.calls[1][0].fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ itemId: 901, field: TITLE_FIELD_KEY, baseValue: '<p>Song (G)</p>', value: '<p>Song</p>' }),
    ]),
  );
});

it('G1: partial save, then their title changed and plans reloaded, drops the remembered title instead of overwriting theirs', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  let rock4pmTitle = '<p>Song (G)</p>';
  let rock4pmKeys = '';
  const plan4pm = () =>
    makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: rock4pmTitle,
          titleText: rock4pmTitle.replace(/<\/?p>/g, ''),
          songItemId: 555,
          songKeys: rock4pmKeys || undefined,
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: rock4pmTitle, SONGITEMID: '555', SONGKEYS: rock4pmKeys },
        },
      ],
    });

  // Second service always fails to load so anyFailed keeps onKeySet reloading plans.
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [
      { channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' },
      { channelId: 2294, name: 'MNL Sunday // Dec 13 // 6PM', time: '6PM' },
    ],
  });
  mockGetServicePlan.mockImplementation(async (id: number) =>
    id === 2293 ? { success: true, plan: plan4pm() } : { success: false, error: '6PM down.' },
  );

  // 1st tap: key Bb stored, title write refused (remembered).
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [{ target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' }],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  const firstBtn = await screen.findByRole('button', { name: 'Also set for 4PM, now G' });
  fireEvent.click(firstBtn);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));

  // Someone else retitles 4PM and a reload brings their title into the local copy.
  rock4pmKeys = 'Bb';
  rock4pmTitle = '<p>Song - acoustic (G)</p>';
  const readsBeforeReload = mockGetServicePlan.mock.calls.length;
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(mockGetServicePlan.mock.calls.length).toBeGreaterThan(readsBeforeReload));
  await act(async () => {
    await Promise.resolve();
  });

  // 2nd tap must NOT send the stale remembered title over their new title.
  const retryBtn = screen.getByRole('button', { name: 'Also set for 4PM' });
  fireEvent.click(retryBtn);
  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalledTimes(2));
  const retryFields = mockSaveDraft.mock.calls[1][0].fields as Array<{ field: string; baseValue: string; value: string }>;
  expect(retryFields.find((f) => f.field === TITLE_FIELD_KEY)).toBeUndefined();
});

it('G2: partial save, then their key changed to C: tap reads 4PM, calls no saveDraft, shows conflict and "now C"; tap again stores key and title', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  let rock4pmKeys = '';
  const rock4pmTitle = '<p>Song (G)</p>';
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }],
  });
  mockGetServicePlan.mockImplementation(async () => ({
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: rock4pmTitle,
          titleText: rock4pmTitle.replace(/<\/?p>/g, ''),
          songItemId: 555,
          songKeys: rock4pmKeys || undefined,
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: rock4pmTitle, SONGITEMID: '555', SONGKEYS: rock4pmKeys },
        },
      ],
    }),
  }));

  // 1st tap: key Bb stored, title refused. Normal first tap must make NO extra getServicePlan read.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  const firstBtn = await screen.findByRole('button', { name: 'Also set for 4PM, now G' });
  expect(mockGetServicePlan).toHaveBeenCalledTimes(1);
  fireEvent.click(firstBtn);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));
  expect(mockGetServicePlan).toHaveBeenCalledTimes(1);
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Someone else in 4PM changes the key to C.
  rock4pmKeys = 'C';
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Key changed in 4PM by someone else.'));
  expect(mockGetServicePlan).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  const afterConflictBtn = screen.getByRole('button', { name: 'Also set for 4PM, now C' });
  expect(afterConflictBtn).toBeInTheDocument();

  // Tap again: Rock still holds C (matches updated local copy), so saveDraft stores both key and remembered title.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'stored' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  fireEvent.click(afterConflictBtn);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));
  expect(mockGetServicePlan).toHaveBeenCalledTimes(3);
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft.mock.calls[1][0].fields).toEqual([
    expect.objectContaining({ itemId: 901, field: SONG_KEYS_FIELD_KEY, baseValue: 'C', value: 'Bb', songItemId: 555 }),
    expect.objectContaining({ itemId: 901, field: TITLE_FIELD_KEY, baseValue: '<p>Song (G)</p>', value: '<p>Song</p>' }),
  ]);
});

it('G2: retry drops remembered title when title or song changed, and writes nothing when getServicePlan fails or row is gone', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  const make4pm = (overrides?: Partial<ServicePlan['activities'][number]>) =>
    makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: '<p>Song (G)</p>',
          titleText: 'Song (G)',
          songItemId: 555,
          songKeys: undefined,
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Song (G)</p>', SONGITEMID: '555', SONGKEYS: '' },
          ...overrides,
        },
      ],
    });
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }],
  });
  mockGetServicePlan.mockResolvedValueOnce({ success: true, plan: make4pm() });

  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Also set for 4PM, now G' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));

  // Re-read fails: writes nothing, says it could not be saved.
  mockGetServicePlan.mockResolvedValueOnce({ success: false, error: 'Read failed.' });
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not save key for 4PM.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Row is gone in fresh read: writes nothing, says it could not be saved.
  mockGetServicePlan.mockResolvedValueOnce({ success: true, plan: makePlan(2293, { songKeysEnabled: true, activities: [] }) });
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not save key for 4PM.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Both title and key changed: writes nothing, names both, drops remembered title (so next tap does no extra read).
  mockGetServicePlan.mockResolvedValueOnce({
    success: true,
    plan: make4pm({
      title: '<p>New Title (D)</p>',
      titleText: 'New Title (D)',
      songKeys: 'C',
      fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>New Title (D)</p>', SONGITEMID: '555', SONGKEYS: 'C' },
    }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title and key changed in 4PM by someone else.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Remembered title was dropped, so tapping again makes no extra getServicePlan read and sends only the key.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'saved',
    items: [{ target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' }],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });
  const readsBefore = mockGetServicePlan.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM, now C' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Set for 4PM'));
  expect(mockGetServicePlan).toHaveBeenCalledTimes(readsBefore);
  expect(mockSaveDraft).toHaveBeenCalledTimes(2);
  expect(mockSaveDraft.mock.calls[1][0].fields).toEqual([
    expect.objectContaining({ itemId: 901, field: SONG_KEYS_FIELD_KEY, baseValue: 'C', value: 'Bb', songItemId: 555 }),
  ]);
});

it('H1 (a): after a retry drops the remembered title because their title changed, a tap when their key changed to C reads 4PM, calls no saveDraft, shows conflict and "now C"', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  let rock4pmKeys = '';
  let rock4pmTitle = '<p>Song (G)</p>';
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }],
  });
  mockGetServicePlan.mockImplementation(async () => ({
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: rock4pmTitle,
          titleText: rock4pmTitle.replace(/<\/?p>/g, ''),
          songItemId: 555,
          songKeys: rock4pmKeys || undefined,
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: rock4pmTitle, SONGITEMID: '555', SONGKEYS: rock4pmKeys },
        },
      ],
    }),
  }));

  // Partial save: key Bb stored, title refused.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Also set for 4PM, now G' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Their title changes in Rock: retry read detects title change, drops remembered title, no saveDraft.
  rock4pmKeys = 'Bb';
  rock4pmTitle = '<p>Song - acoustic (G)</p>';
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title changed in 4PM by someone else.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Now their key changes to C while rememberedTitle is already dropped: must STILL re-read 4PM.
  rock4pmKeys = 'C';
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Key changed in 4PM by someone else.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Also set for 4PM, now C' })).toBeInTheDocument();
});

it('H1 (b): after a reload brought their title in and dropped the remembered title, a tap when their key changed to C reads 4PM, calls no saveDraft, shows conflict and "now C"', async () => {
  offerKeys = 'Bb';
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  let rock4pmKeys = '';
  let rock4pmTitle = '<p>Song (G)</p>';
  // Second service always fails so anyFailed lets onKeySet reload 4PM.
  mockListApplyTargets.mockResolvedValue({
    success: true,
    targets: [
      { channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' },
      { channelId: 2294, name: 'MNL Sunday // Dec 13 // 6PM', time: '6PM' },
    ],
  });
  mockGetServicePlan.mockImplementation(async (id: number) =>
    id === 2293
      ? {
          success: true,
          plan: makePlan(2293, {
            songKeysEnabled: true,
            activities: [
              {
                ...baseRow,
                id: 901,
                title: rock4pmTitle,
                titleText: rock4pmTitle.replace(/<\/?p>/g, ''),
                songItemId: 555,
                songKeys: rock4pmKeys || undefined,
                siblingKey: 'sib-1',
                fields: { ...baseRow.fields, ACTIVITYTITLE: rock4pmTitle, SONGITEMID: '555', SONGKEYS: rock4pmKeys },
              },
            ],
          }),
        }
      : { success: false, error: '6PM down.' },
  );

  // Partial save: key Bb stored, title refused.
  mockSaveDraft.mockResolvedValueOnce({
    status: 'partial',
    items: [
      { target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' },
      { target: { kind: 'field', itemId: 901, field: TITLE_FIELD_KEY }, state: 'not-stored', error: 'Title locked.' },
    ],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  renderWorkspace(source);
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Also set for 4PM, now G' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Title locked.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);

  // Reload brings their title (and key Bb) into the local copy.
  rock4pmKeys = 'Bb';
  rock4pmTitle = '<p>Song - acoustic (G)</p>';
  const readsBeforeReload = mockGetServicePlan.mock.calls.length;
  act(() => {
    capturedDraft?.onKeySet?.();
  });
  await waitFor(() => expect(mockGetServicePlan.mock.calls.length).toBeGreaterThan(readsBeforeReload));
  await act(async () => {
    await Promise.resolve();
  });

  // Then their key changes to C in Rock before the user taps again.
  rock4pmKeys = 'C';
  fireEvent.click(screen.getByRole('button', { name: 'Also set for 4PM' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Key changed in 4PM by someone else.'));
  expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Also set for 4PM, now C' })).toBeInTheDocument();
});

it('F1: sends nothing to the other service once another person is signed in on this device, also when that happens while it is read', async () => {
  const source = makePlan(2291, {
    songKeysEnabled: true,
    activities: fixturePlan({ canEdit: true }).activities.map((a) =>
      a.id === ACT.fastSongs ? { ...a, songItemId: 555, siblingKey: 'sib-1' } : a,
    ),
  });
  const baseRow = source.activities[0];
  const read = {
    success: true,
    plan: makePlan(2293, {
      songKeysEnabled: true,
      activities: [
        {
          ...baseRow,
          id: 901,
          title: '<p>Song</p>',
          titleText: 'Song',
          songItemId: 555,
          songKeys: 'G',
          siblingKey: 'sib-1',
          fields: { ...baseRow.fields, ACTIVITYTITLE: '<p>Song</p>', SONGITEMID: '555', SONGKEYS: 'G' },
        },
      ],
    }),
  };
  mockListApplyTargets.mockResolvedValue({ success: true, targets: [{ channelId: 2293, name: 'MNL Sunday // Dec 13 // 4PM', time: '4PM' }] });
  mockGetServicePlan.mockResolvedValue(read);
  mockSaveDraft.mockResolvedValue({
    status: 'saved',
    items: [{ target: { kind: 'field', itemId: 901, field: SONG_KEYS_FIELD_KEY }, state: 'stored' }],
    newIds: {},
    changes: [],
    conflicts: [],
    history: { recorded: false, reason: 'unchanged' },
  });

  expect(holdDevice()).toBe(true);
  const mine = localStorage.getItem(DEVICE_TURN_KEY)!;
  try {
    renderWorkspace(source);
    act(() => {
      capturedDraft?.onKeySet?.();
    });
    await waitFor(() => expect(capturedDraft?.otherServiceKeyTargets?.(555, ACT.fastSongs)).toHaveLength(1));
    const [target] = capturedDraft!.otherServiceKeyTargets!(555, ACT.fastSongs);

    // The key is the one 4PM has, so 4PM is read again first. Meanwhile another person signs in in another tab.
    mockGetServicePlan.mockImplementationOnce(async () => {
      localStorage.setItem(DEVICE_TURN_KEY, 'another-turn');
      return read;
    });
    const answered = jest.fn();
    await act(async () => {
      void capturedDraft!.applyKeyToOtherService!(target, 'G').then(answered);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(mockGetServicePlan).toHaveBeenCalledTimes(2);
    expect(mockSaveDraft).not.toHaveBeenCalled();
    expect(answered).not.toHaveBeenCalled();

    // The same tap is sent when the device is still this person's.
    localStorage.setItem(DEVICE_TURN_KEY, mine);
    let res;
    await act(async () => {
      res = await capturedDraft!.applyKeyToOtherService!(target, 'G');
    });
    expect(res).toEqual({ ok: true });
    expect(mockSaveDraft).toHaveBeenCalledTimes(1);
  } finally {
    localStorage.setItem(DEVICE_TURN_KEY, mine);
  }
});
