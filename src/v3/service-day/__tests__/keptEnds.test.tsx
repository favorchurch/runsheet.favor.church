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
import { DEVICE_TURN_KEY, sendAsMine } from '@/v3/offline/deviceTurn';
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
const NEXT = { personId: 5033, campus: 'MNL' };
const plans = new Map([1, 2].flatMap((id) => [true, false].map((canEdit) => [`${id} ${canEdit}`, fixturePlan({ canEdit, channelId: id })] as const)));
const send = jest.fn(async (input: SaveDraftInput) => stored(input));
/** What a Save waits for before it is sent, as for its code. */
let loaded = Promise.resolve();
const sendWhenLoaded = async (input: SaveDraftInput) => {
  await loaded;
  return sendAsMine(() => send(input));
};
let device: DraftDevice;
const openDevice = async () => device;

function Service({ id, canEdit = true, person = PERSON }: { id: number; canEdit?: boolean; person?: typeof PERSON }) {
  const plan = plans.get(`${id} ${canEdit}`)!;
  const { controller, count, ready } = useRunsheetDraft({ plan, identity: canEdit ? person : null, view: 'table', send: sendWhenLoaded, device, tabs: null, keep: true });
  const { lost, remove } = useLostChanges(plan, person, undefined, openDevice);
  const marks = useKeptMarks();
  return (
    <>
      <p>
        {id}: {count} changed, kept {[...marks].join() || 'none'}, {lost ? 'lost some' : 'lost none'}{ready ? '' : ', reading'}
      </p>
      <button onClick={() => controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'New ' + id })}>Type</button>
      <button onClick={() => void controller.save()}>Save</button>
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
  send.mockClear();
  loaded = Promise.resolve();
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

describe('when a refresh brings another person', () => {
  const page = (layout: typeof PERSON, id: number, person: typeof PERSON) => (
    <AppShell
      user={{ name: layout === NEXT ? 'Sam Cruz' : 'Rina Torres', initials: 'RT', campus: 'Manila' }}
      confirmed={{ personId: layout.personId, campuses: ['MNL'], accessStamp: layout.personId + '.access' }}
      readAt={layout === NEXT ? '2026-12-12T00:01:00.000Z' : '2026-12-12T00:00:01.000Z'}
    >
      <Service key={`${person.personId} ${id}`} id={id} person={person} />
    </AppShell>
  );

  it.each([
    ['on screen when both come together', 1, NEXT],
    ['on screen when the layout comes first', 1, PERSON],
    ['of a service switched away from', 2, NEXT],
  ])('nothing is asked about or sent any more of a draft %s', async (_name, last, pageOf) => {
    const { rerender } = render(page(PERSON, 1, PERSON));
    await settled();
    await press('Type');
    await act(async () => rerender(page(PERSON, last, PERSON)));
    await settled();

    await act(async () => rerender(page(NEXT, 1, pageOf)));
    expect(screen.queryByRole('button', { name: 'Type' })).toBeNull();
    expect(hasUnsaved('/roster')).toBe(false);
    expect(asksToClose()).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['another person', NEXT, 0],
    ['the same person', PERSON, 1],
  ])('sends a Save that was still waiting only for the person who pressed it: %s', async (_name, layout, sent) => {
    let ready = () => {};
    loaded = new Promise((resolve) => (ready = resolve));
    const { rerender } = render(page(PERSON, 1, PERSON));
    await settled();
    await press('Type');
    await press('Save');
    await act(async () => rerender(page(layout, 1, layout)));
    await act(async () => ready());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(send).toHaveBeenCalledTimes(sent);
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
