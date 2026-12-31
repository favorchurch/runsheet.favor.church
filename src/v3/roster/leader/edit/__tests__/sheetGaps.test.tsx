/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { PRODUCTION } from '../../fixtureData';
import type { SaveServices } from '../../saves/saveQueue';
import { at, DAY, fakeServices, flush, saved } from '../../saves/__fixtures__/fake';
import { cellTarget, dayTarget, dutyTarget, renderEditor } from '../__fixtures__/harness';
import { subjectOf } from '../editModel';
import type { Change } from '../editTypes';
import { createFixtureStore } from '../fixtureServices';

// The sheet's own history step is covered in historyStep.test.ts.
jest.mock('../historyStep', () => ({ sheetClosed: () => undefined }));

const FAILED = { ok: false, kind: 'write-failed', error: 'Rock did not accept it.' } as const;
const settle = () => act(async () => undefined);
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const heading = (name: string) => screen.getByRole('heading', { name });

/** A change already on its way, answered when the test says. */
async function pending(view: ReturnType<typeof renderEditor>, change: Change) {
  const fake = fakeServices();
  await act(async () => {
    view.saves.add({ team: PRODUCTION, change, services: fake.services as SaveServices });
    await flush();
  });
  return fake;
}

function firstIn(position: string, action: 'remove' | 'mark-accepted'): Change {
  const { place, occupants } = at(position);
  return { action, subject: subjectOf(occupants[0]), at: place };
}

async function choosePosition(position: string) {
  const select = screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement;
  const option = Array.from(select.options).find((o) => o.textContent?.startsWith(`${position} · 9AM`));
  fireEvent.change(select, { target: { value: option!.value } });
  await click('Continue');
}

/** Member schedule's Assign: the 9AM service, then the position. */
async function assignAtNine(position: string) {
  await click('Sunday AM · 9AM');
  await choosePosition(position);
}

describe('the conflict check while a removal is still saving', () => {
  it('does not warn about the place being left, and sends no override when the removal then fails', async () => {
    const view = renderEditor(dayTarget(0, 'Bea Villanueva'));
    await settle();
    const removal = await pending(view, firstIn('Director', 'remove'));
    await assignAtNine('Camera 2');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(() => removal.answer(FAILED));
    await settle();
    expect(view.spies.assign).toHaveBeenCalledTimes(1);
    expect(view.spies.assign.mock.calls[0][0]).not.toHaveProperty('overrideConflicts');
  });

  it('does not warn when the removal lands after Rock was read and before the answer is back', async () => {
    const store = createFixtureStore();
    const read = store.services.people;
    let answer = () => {};
    store.services.people = async (input) => {
      const early = await read(input);
      return new Promise((resolve) => {
        answer = () => resolve(early);
      });
    };
    const view = renderEditor(dayTarget(0, 'Bea Villanueva'), { services: store.services });
    await settle();
    const removal = await pending(view, firstIn('Director', 'remove'));
    await assignAtNine('Camera 2');
    await act(() => removal.answer(saved('remove')));
    await act(async () => answer());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(view.spies.assign).toHaveBeenCalledTimes(1);
    expect(view.spies.assign.mock.calls[0][0]).not.toHaveProperty('overrideConflicts');
  });

  it('still warns about another place the person holds', async () => {
    const store = createFixtureStore();
    const screens = at('Screens').place;
    store.place({ date: DAY, scheduleId: screens.scheduleId, locationId: screens.locationId, personId: at('Director').occupants[0].personId! });
    const view = renderEditor(dayTarget(0, 'Bea Villanueva'), { services: store.services });
    await settle();
    await pending(view, firstIn('Director', 'remove'));
    await assignAtNine('Camera 2');
    const warning = within(screen.getByRole('dialog')).getByRole('alert');
    expect(warning).toHaveTextContent('Screens');
    expect(warning).not.toHaveTextContent('Director');
    expect(screen.getByRole('button', { name: 'Assign anyway' })).toBeInTheDocument();
  });
});

describe('the conflict check while an assign is still saving', () => {
  it('warns about the place the person is on the way to', async () => {
    const view = renderEditor(dayTarget(0, 'Bea Villanueva'));
    await settle();
    await pending(view, { action: 'assign', person: { personId: at('Director').occupants[0].personId!, name: 'Bea Villanueva' }, to: at('Screens').place, others: 0 });
    await assignAtNine('Camera 2');
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Screens');
    expect(screen.getByRole('button', { name: 'Assign anyway' })).toBeInTheDocument();
    expect(view.spies.assign).not.toHaveBeenCalled();
  });
});

describe('focus in the sheet', () => {
  it('stays in the search box when a finished save changes the title', async () => {
    const view = renderEditor(cellTarget('Camera 2'));
    await settle();
    const fake = await pending(view, { action: 'assign', person: { personId: 106, name: 'Ana Lopez' }, to: at('Camera 2').place, others: 0 });
    expect(heading('Add another person')).toBeInTheDocument();
    const search = screen.getByRole('searchbox', { name: 'Team member or guest' });
    search.focus();
    await act(() => fake.answer(FAILED));
    expect(heading('Assign someone')).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it.each([
    [
      'an assign',
      () => dayTarget(4, 'Paolo Reyes'),
      async () => assignAtNine('Camera 2'),
      'Assign Paolo Reyes',
      'Assign?',
    ],
    [
      'a move, whose title does not change',
      () => dutyTarget('Director', 'Bea'),
      async () => {
        await click('Move');
        await choosePosition('Camera 2');
      },
      'Move?',
      'Move?',
    ],
  ])('moves to the heading when "checking" becomes its question: %s', async (_name, target, choose, checking, question) => {
    const store = createFixtureStore();
    const read = store.services.people;
    let answer = () => Promise.resolve();
    store.services.people = (input) =>
      new Promise((resolve) => {
        answer = async () => resolve(await read(input));
      });
    renderEditor(target(), { services: store.services });
    await settle();
    await choose();
    expect(heading(checking)).toHaveFocus();
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await act(() => answer());
    expect(screen.queryByText('Checking availability…')).not.toBeInTheDocument();
    expect(heading(question)).toHaveFocus();
  });
});

describe('others in the same cell while one entry saves', () => {
  it('can still be managed', async () => {
    const view = renderEditor(cellTarget('Camera 1'));
    await settle();
    await pending(view, firstIn('Camera 1', 'mark-accepted'));
    const assigned = screen.getByRole('region', { name: 'Already assigned' });
    expect(within(assigned).getByRole('button', { name: /^Jun Dela Cruz/ })).toBeDisabled();
    const carlo = within(assigned).getByRole('button', { name: /^Carlo Mendoza/ });
    expect(carlo).toBeEnabled();
    fireEvent.click(carlo);
    await settle();
    expect(screen.getByRole('dialog', { name: 'Carlo Mendoza' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
  });
});
