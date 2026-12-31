/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SaveDraftInput } from '@/lib/v3/plan/draft/types';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { useKeptMarks } from '@/v3/draft/kept';
import { askToLeave, hasUnsaved, keepEditing } from '@/v3/draft/leave/guard';
import { useLostChanges } from '@/v3/draft/useLostChanges';
import { useRunsheetDraft } from '@/v3/draft/useRunsheetDraft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { DEVICE_TURN_KEY } from '@/v3/offline/deviceTurn';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { rememberDay } from '../day';

/*
 * A draft kept through a switch (issue 670) ends with the person's right to it: when the device has another person
 * (issue 647), and when they may no longer edit the service (issue 555).
 */
jest.mock('next/navigation', () => ({ usePathname: () => '/services/1', useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/v3/shell/loadAgain', () => ({ loadAgain: jest.fn() }));

const PERSON = { personId: 4021, campus: 'MNL' };
const plans = new Map([1, 2].flatMap((id) => [true, false].map((canEdit) => [`${id} ${canEdit}`, fixturePlan({ canEdit, channelId: id })] as const)));
const send = jest.fn(async (input: SaveDraftInput) => stored(input));
let device: DraftDevice;
const openDevice = async () => device;

function Service({ id, canEdit = true }: { id: number; canEdit?: boolean }) {
  const plan = plans.get(`${id} ${canEdit}`)!;
  const { controller, count, ready } = useRunsheetDraft({ plan, identity: canEdit ? PERSON : null, view: 'table', send, device, tabs: null, keep: true });
  const { lost, remove } = useLostChanges(plan, PERSON, undefined, openDevice);
  const marks = useKeptMarks();
  return (
    <>
      <p>
        {id}: {count} changed, kept {[...marks].join() || 'none'}, {lost ? 'lost some' : 'lost none'}{ready ? '' : ', reading'}
      </p>
      <button onClick={() => controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'New ' + id })}>Type</button>
      <button onClick={() => void remove()}>Delete</button>
    </>
  );
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const settled = () => waitFor(() => expect(screen.queryByText(/reading$/)).toBeNull());
/** Whether the browser would ask before the page goes. */
const asksToClose = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

beforeEach(async () => {
  window.localStorage.clear();
  resetReadAccessForTests();
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
  device = await openDraftDevice(createFakeIndexedDb() as never);
  rememberDay(1, [
    { channelId: 1, text: '10AM' },
    { channelId: 2, text: '4PM' },
  ]);
});
afterEach(() => {
  keepEditing();
  cleanup();
  rememberDay(1, []);
});

describe('when the device has another person', () => {
  const page = (id: number) => (
    <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={{ personId: 4021, campuses: ['MNL'], accessStamp: '4021' }} readAt="2026-12-12T00:00:01.000Z">
      <Service key={id} id={id} />
    </AppShell>
  );
  const changeHands = () =>
    act(async () => {
      window.localStorage.setItem(DEVICE_TURN_KEY, 'other-turn');
      window.dispatchEvent(new StorageEvent('storage', { key: DEVICE_TURN_KEY }));
    });

  it.each([
    ['of the service on screen', 1],
    ['of a service switched away from', 2],
  ])('drops the draft %s, so that nothing stops the full load or is asked about', async (_name, last) => {
    const { rerender } = render(page(1));
    await settled();
    await press('Type');
    await act(async () => rerender(page(last)));
    await settled();
    // The page on screen has no guard of its own here.
    expect(asksToClose()).toBe(last === 2);

    await changeHands();
    expect(screen.queryByRole('button', { name: 'Type' })).toBeNull();
    expect(asksToClose()).toBe(false);
    expect(hasUnsaved('/roster')).toBe(false);
  });

  it('takes away an open question about a kept service', async () => {
    const { rerender } = render(page(1));
    await settled();
    await press('Type');
    await act(async () => rerender(page(2)));
    await settled();
    await act(async () => askToLeave(jest.fn(), '/roster'));
    expect(screen.getByRole('dialog', { name: /10AM/ })).toBeInTheDocument();
    await changeHands();
    expect(screen.queryByText(/10AM/)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('when the person may no longer edit the service', () => {
  it.each([
    ['while it is open', false],
    ['while another service of the day is open', true],
  ])('asks nothing about its changes, and Delete removes them for good: %s', async (_name, away) => {
    const { rerender } = render(<Service key={1} id={1} />);
    await settled();
    await press('Type');
    if (away) {
      await act(async () => rerender(<Service key={2} id={2} />));
      await settled();
      expect(screen.getByText(/kept 1/)).toBeInTheDocument();
    }
    await act(async () => rerender(<Service key={1} id={1} canEdit={false} />));
    await waitFor(() => expect(screen.getByText('1: 0 changed, kept none, lost some')).toBeInTheDocument());
    expect(asksToClose()).toBe(false);

    await press('Delete');
    await waitFor(() => expect(screen.getByText(/lost none/)).toBeInTheDocument());
    await act(async () => rerender(<Service key={1} id={1} />));
    await settled();
    expect(screen.getByText('1: 0 changed, kept none, lost none')).toBeInTheDocument();
  });
});
