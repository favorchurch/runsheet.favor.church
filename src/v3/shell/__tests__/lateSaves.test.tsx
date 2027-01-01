/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';
import { DEVICE_TURN_KEY, holdDevice, leaveDevice, passDevice, resetDeviceTurnForTests } from '@/v3/offline/deviceTurn';
import { LIVE_EDIT_SERVICES } from '@/v3/roster/leader/edit/liveServices';
import type { FieldSync } from '@/v3/sync/fieldSync';
import { useFieldSync } from '@/v3/sync/useFieldSync';

/*
 * A change that still waits when the device changes hands (issues 595 and 647). The server saves under whoever is
 * signed in as it arrives, so it is not sent: not as the page closes, and not from the roster's queue, which outlives it.
 */
const write = jest.fn(async () => ({ ok: true }));
jest.mock('@/server-actions/v3/roster/leader/write/leaderWriteActions', () => ({
  assignLeaderPerson: () => write(),
  markLeaderAssignmentAccepted: () => write(),
  moveLeaderAssignment: () => write(),
  removeLeaderAssignment: () => write(),
  resendLeaderConfirmation: () => write(),
}));

let sync: FieldSync;
const save = jest.fn(async () => ({ status: 'saved' }) as never);
function Editor() {
  sync = useFieldSync({ save, online: true }).sync;
  return null;
}
function typeAndLeave(before: () => void): void {
  const { unmount } = render(<Editor />);
  act(() => sync.edit(1, 'Title', 'Typed', 'Loaded'));
  before();
  unmount();
}
/** Another person in another tab. */
const changeHands = () => window.localStorage.setItem(DEVICE_TURN_KEY, 'other-turn');

const post = jest.fn(async () => ({ json: async () => ({ ok: true, results: [] }) }));
beforeEach(() => {
  window.localStorage.clear();
  resetDeviceTurnForTests();
  holdDevice();
  jest.clearAllMocks();
  Object.assign(globalThis, { fetch: post });
});

it('sends a typed value that waits when the same person leaves the page', () => {
  typeAndLeave(() => undefined);
  expect(save).toHaveBeenCalledTimes(1);
});

it('does not send it once the device has changed hands', () => {
  typeAndLeave(changeHands);
  expect(save).not.toHaveBeenCalled();
});

it('still sends it while a Sign out pressed here leaves', () => {
  typeAndLeave(() => {
    leaveDevice('/signed-out');
    passDevice();
  });
  expect(save).toHaveBeenCalledTimes(1);
});

const WRITES = ['assign', 'remove', 'move', 'resend', 'markAccepted'] as const;
it.each(WRITES)('sends no roster %s after the device has changed hands', async (name) => {
  await LIVE_EDIT_SERVICES[name]({} as never);
  expect(write).toHaveBeenCalledTimes(1);
  changeHands();
  const answered = jest.fn();
  void LIVE_EDIT_SERVICES[name]({} as never).then(answered, answered);
  await act(async () => undefined);
  expect(write).toHaveBeenCalledTimes(1);
  // No answer, so no failure with a person's name is told on a page that is about to load again.
  expect(answered).not.toHaveBeenCalled();
});

it('sends no roster changes of a leaving page after the device has changed hands', async () => {
  await LIVE_EDIT_SERVICES.sendAway!([]);
  expect(post).toHaveBeenCalledTimes(1);
  changeHands();
  void LIVE_EDIT_SERVICES.sendAway!([]);
  expect(post).toHaveBeenCalledTimes(1);
});
