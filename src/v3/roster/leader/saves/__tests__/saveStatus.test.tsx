/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../../../fixtureData';
import { RosterScreen } from '../../../RosterScreen';
import { fixtureLoaders, fixtureScope, PRODUCTION } from '../../fixtureData';
import type { LeaderView } from '../../types';
import { createSaveQueue, type SaveQueue } from '../saveQueue';
import { SaveStatus } from '../SaveStatus';
import { add, ANA, fakeServices, flush, MIGS, saved } from '../__fixtures__/fake';

const DATA = { state: 'ready', assignments: volunteerAssignments() } as const;
const SCOPE = { ok: true, data: fixtureScope([PRODUCTION]) } as const;
const LOADERS = fixtureLoaders();
const FAILED = { ok: false, kind: 'write-failed', error: 'Rock did not accept it.' } as const;

const settle = () => act(async () => undefined);
const run = (step: () => unknown) =>
  act(async () => {
    step();
    await flush();
  });

async function open({ view = 'team', online = true, today = FIXTURE_TODAY }: { view?: LeaderView; online?: boolean; today?: string } = {}) {
  const saves = createSaveQueue({ holdMs: Infinity });
  const fake = fakeServices();
  const screenWith = (connected: boolean) => (
    <RosterScreen
      today={today}
      data={DATA}
      respond={fixtureRespond}
      online={connected}
      leader={{ scope: SCOPE, loaders: LOADERS, saves, homeCampus: 'MNL', onEdit: () => undefined, initial: { view } }}
    />
  );
  const rendered = render(screenWith(true));
  await settle();
  const save = (position: string, who = MIGS, hold = false) =>
    run(() => saves.add({ team: PRODUCTION, change: add(who, position), services: fake.services, hold }));
  /** Adds someone and has Rock refuse it, so it is listed. */
  const fail = async (position: string, who = MIGS) => {
    await save(position, who);
    await act(() => fake.answer(FAILED));
  };
  const setOnline = async () => {
    rendered.rerender(screenWith(online));
    await settle();
  };
  return { saves, fake, save, fail, setOnline };
}

const entries = () => within(screen.getByRole('region', { name: 'Changes that need you' })).getAllByRole('listitem');
/** Presses a failure's button the way a keyboard does: it has focus when it is pressed. */
const press = async (entry: HTMLElement, name: string) => {
  const button = within(entry).getByRole('button', { name });
  button.focus();
  fireEvent.click(button);
  await settle();
};
const cell = (position: string) => screen.getByRole('button', { name: new RegExp(`^Edit ${position}, Sun 20 Dec, Sunday AM 9AM,`) });

beforeEach(() => window.history.replaceState(null, '', '/roster'));

describe('focus after a failure is answered or dismissed', () => {
  it('goes to the next failure in the list', async () => {
    const r = await open();
    await r.fail('Camera 2');
    await r.fail('Stage manager');
    const [first, second] = entries();
    await press(first, 'Dismiss');
    expect(second).toHaveFocus();
  });

  it('goes to the failure left above when the last one is dismissed', async () => {
    const r = await open();
    await r.fail('Camera 2');
    await r.fail('Stage manager');
    await r.fail('Camera 2', ANA);
    const [, second, third] = entries();
    await press(third, 'Dismiss');
    expect(second).toHaveFocus();
  });

  it.each([
    ['the first is dismissed, not the last', 0, 1],
    ['a middle one is dismissed, not the one above', 1, 2],
  ])('takes the one right after it when %s', async (_name, dismissed, focused) => {
    const r = await open();
    await r.fail('Camera 2');
    await r.fail('Stage manager');
    await r.fail('Camera 2', ANA);
    const listed = entries();
    await press(listed[dismissed], 'Dismiss');
    expect(listed[focused]).toHaveFocus();
  });

  it('goes to the page itself when the view has nothing to hold it yet', async () => {
    const saves = createSaveQueue({ holdMs: 0 });
    const fake = fakeServices();
    render(
      <main tabIndex={-1}>
        <SaveStatus saves={saves} gridShown={false} online />
      </main>,
    );
    await run(() => saves.add({ team: PRODUCTION, change: add(MIGS, 'Camera 2'), services: fake.services }));
    await act(() => fake.answer(FAILED));
    await press(entries()[0], 'Dismiss');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('goes to the changed cell when none is left', async () => {
    const r = await open();
    await r.fail('Camera 2');
    await press(entries()[0], 'Dismiss');
    expect(screen.queryByRole('region', { name: 'Changes that need you' })).not.toBeInTheDocument();
    expect(cell('Camera 2')).toHaveFocus();
  });

  it('goes to the changed cell after an answer too', async () => {
    const r = await open();
    await r.fail('Camera 2');
    await press(entries()[0], 'Try again');
    expect(r.fake.sent).toHaveLength(2);
    expect(cell('Camera 2')).toHaveFocus();
  });

  it('goes to the changed cell while offline, when the cell is not a button', async () => {
    const r = await open({ online: false });
    await r.fail('Camera 2');
    await r.setOnline();
    await press(entries()[0], 'Dismiss');
    expect(document.activeElement).toHaveClass('v3-lr-cell');
    expect(document.activeElement?.closest('[data-cell]')).toHaveAttribute('data-cell', expect.stringMatching(/:2026-12-20$/));
  });

  it('goes to the changed cell when its service is past and still on the grid', async () => {
    const r = await open({ today: '2026-12-21' });
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    await settle();
    await r.fail('Camera 2');
    await press(entries()[0], 'Dismiss');
    expect(document.activeElement).toHaveClass('v3-lr-cell');
    expect(document.activeElement?.tagName).toBe('DIV');
    expect(document.activeElement).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement?.closest('[data-cell]')).toHaveAttribute('data-cell', expect.stringMatching(/:2026-12-20$/));
  });

  it('goes to the grid when the changed cell is not on it', async () => {
    const r = await open();
    await r.fail('Camera 2');
    fireEvent.change(screen.getByRole('combobox', { name: 'Date' }), { target: { value: '2026-12-27' } });
    await press(entries()[0], 'Dismiss');
    expect(screen.getByRole('region', { name: 'Team by date and service time' })).toHaveFocus();
  });

  it.each([
    ['member', () => screen.getByRole('combobox', { name: 'Member schedule' })],
    ['mine', () => screen.getByRole('button', { name: 'My roster' })],
  ] as const)('goes to a control of the %s view, which has no grid', async (view, control) => {
    const r = await open({ view });
    await r.fail('Camera 2');
    await press(entries()[0], 'Dismiss');
    expect(control()).toHaveFocus();
  });

  it('stays where it is when it was not in the list', async () => {
    const r = await open();
    await r.fail('Camera 2');
    const tab = screen.getByRole('button', { name: 'Team grid' });
    tab.focus();
    fireEvent.click(within(entries()[0]).getByRole('button', { name: 'Dismiss' }));
    await settle();
    expect(tab).toHaveFocus();
  });
});

describe('a failure as a screen reader hears it', () => {
  it('is a list item with the alert inside it, and is not announced again when another is dismissed', async () => {
    const r = await open();
    await r.fail('Camera 2');
    await r.fail('Stage manager');
    const [first, second] = entries();
    for (const entry of [first, second]) expect(within(entry).getByRole('alert')).toHaveTextContent('Not added');
    const alert = within(second).getByRole('alert');
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(alert, { childList: true, characterData: true, subtree: true });
    await press(first, 'Dismiss');
    expect(screen.getByRole('alert')).toBe(alert);
    expect([...changes, ...observer.takeRecords()]).toEqual([]);
    observer.disconnect();
  });
});

describe('the hidden status line', () => {
  const line = () => document.querySelector('[role="status"][aria-live="polite"]') as HTMLElement;
  const answer = (queue: { fake: ReturnType<typeof fakeServices> }, result: unknown = saved()) => act(() => queue.fake.answer(result));
  const undo = (saves: SaveQueue, name: string) => run(() => saves.undo(saves.getSnapshot().items.find((i) => i.change.action === 'assign' && i.change.person.name === name)!.key));

  it.each([
    ['saved', saved()],
    ['refused', FAILED],
  ])('drops its "Saving" line once the change is %s and nothing waits', async (_name, result) => {
    const r = await open();
    await r.save('Camera 2');
    expect(line()).toHaveTextContent(/^Saving Migs Fernandez to Camera 2/);
    await answer(r, result);
    expect(line()).toBeEmptyDOMElement();
  });

  it('keeps the line while another change still waits', async () => {
    const r = await open();
    await r.save('Camera 2');
    await r.save('Stage manager', ANA);
    await answer(r);
    expect(line()).toHaveTextContent(/^Saving Ana Lopez/);
    await answer(r);
    expect(line()).toBeEmptyDOMElement();
  });

  it('still says a name was taken out after Undo', async () => {
    const r = await open();
    await r.save('Camera 2', MIGS, true);
    await undo(r.saves, MIGS.name);
    expect(line()).toHaveTextContent('Migs Fernandez taken out. Nothing was sent.');
  });
});
