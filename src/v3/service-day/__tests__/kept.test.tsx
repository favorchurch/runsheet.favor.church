/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { openDraftDevice } from '@/v3/draft/device/store';
import { useKeptMarks } from '@/v3/draft/kept';
import { askToLeave, getPending, hasUnsaved, keepEditing, wouldLose } from '@/v3/draft/leave/guard';
import { useLeaveGuard } from '@/v3/draft/leave/useLeaveGuard';
import { useRunsheetDraft } from '@/v3/draft/useRunsheetDraft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { rememberDay, switchesTo } from '../day';
import { KeptLeaveDialog } from '../KeptLeaveDialog';

const PERSON = { personId: 9, campus: 'MNL' };
const DAY = [
  { channelId: 1, text: '10AM' },
  { channelId: 2, text: '4PM' },
];
const plans = new Map([1, 2].map((id) => [id, fixturePlan({ canEdit: true, channelId: id })]));

let device: ReturnType<typeof openDraftDevice>;
let sends: Record<number, jest.Mock<Promise<SaveDraftResult>, [SaveDraftInput]>>;

function Service({ id }: { id: number }) {
  const plan = plans.get(id)!;
  const draft = useRunsheetDraft({ plan, identity: PERSON, view: 'table', send: (input) => sends[id](input), device: device as never, tabs: null, keep: true });
  const { controller, count } = draft;
  const guard = useLeaveGuard({ dirty: count > 0, save: async () => true, discard: () => void controller.drop(), keeps: (href) => switchesTo(id, href), dialog: () => <p>asked</p> });
  const marks = useKeptMarks();
  return (
    <>
      <p>
        {id}: {count} changed, {draft.saving ? 'saving' : 'still'}, {draft.found ? 'found' : 'none found'}, kept {[...marks].join() || 'none'}{draft.ready ? '' : ', reading'}
      </p>
      <button onClick={() => controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'New ' + id })}>Type</button>
      <button onClick={() => controller.undo()}>Undo</button>
      <button onClick={() => void controller.save()}>Save</button>
      {guard.dialog}
      <KeptLeaveDialog onOpen={opened} />
    </>
  );
}
const opened = jest.fn();
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const show = async (id: number) => {
  await act(async () => void view.rerender(<Service key={id} id={id} />));
  await waitFor(() => expect(screen.queryByText(/reading$/)).toBeNull());
};
let view: ReturnType<typeof render>;

beforeEach(async () => {
  opened.mockClear();
  window.history.replaceState(null, '', '/services/1');
  device = await openDraftDevice(createFakeIndexedDb() as never);
  sends = { 1: jest.fn(async (input) => stored(input)), 2: jest.fn(async (input) => stored(input)) };
  rememberDay(1, DAY);
  await act(async () => void (view = render(<Service key={1} id={1} />)));
  await waitFor(() => expect(screen.queryByText(/reading$/)).toBeNull());
});
afterEach(() => {
  rememberDay(1, []);
  cleanup();
});

it('keeps the changes and the Undo of a service while another of its day is open, asking nothing', async () => {
  await press('Type');
  expect(wouldLose('/services/2')).toBe(false);
  expect(wouldLose('/services')).toBe(true);
  await show(2);
  expect(screen.getByText('2: 0 changed, still, none found, kept 1')).toBeInTheDocument();
  await press('Type');
  await show(1);
  expect(screen.getByText('1: 1 changed, still, none found, kept 2')).toBeInTheDocument();
  await press('Undo');
  expect(screen.getByText('1: 0 changed, still, none found, kept 2')).toBeInTheDocument();
  await show(2);
  expect(screen.getByText('2: 1 changed, still, none found, kept none')).toBeInTheDocument();
  await press('Undo');
});

it('ends a Save on its way for its own service', async () => {
  let answer = () => undefined as void;
  sends[1].mockImplementation((input) => new Promise((resolve) => (answer = () => resolve(stored(input)))));
  await press('Type');
  await press('Save');
  await waitFor(() => expect(sends[1]).toHaveBeenCalledTimes(1));
  await show(2);
  expect(screen.getByText(/kept 1$/)).toBeInTheDocument();
  await act(async () => answer());
  await waitFor(() => expect(screen.getByText('2: 0 changed, still, none found, kept none')).toBeInTheDocument());
  expect(sends[2]).not.toHaveBeenCalled();
  await show(1);
  expect(screen.getByText('1: 0 changed, still, none found, kept none')).toBeInTheDocument();
});

it('asks about a kept service, by its name, only on the way out of the day', async () => {
  await press('Type');
  await show(2);
  window.history.replaceState(null, '', '/services/2');
  // Something in this service: the other one has nothing to do with it.
  expect(hasUnsaved()).toBe(false);
  const inside = jest.fn();
  askToLeave(inside);
  expect(inside).toHaveBeenCalled();

  expect(wouldLose('/roster')).toBe(true);
  const leave = jest.fn();
  await act(async () => askToLeave(leave, '/roster'));
  expect(screen.getByRole('dialog', { name: /10AM/ })).toBeInTheDocument();
  await press('Discard');
  await waitFor(() => expect(leave).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/kept none$/)).toBeInTheDocument();
});

it('opens the kept service when its Save does not go through', async () => {
  sends[1].mockResolvedValue({ status: 'failed', error: 'No' } as SaveDraftResult);
  await press('Type');
  await show(2);
  const leave = jest.fn();
  await act(async () => askToLeave(leave, '/roster'));
  await act(async () => void fireEvent.click(screen.getByRole('dialog').querySelector('.v3-btn-primary')!));
  await waitFor(() => expect(opened).toHaveBeenCalledWith(1));
  expect(leave).not.toHaveBeenCalled();
  expect(getPending()).toBeNull();
  keepEditing();
});
