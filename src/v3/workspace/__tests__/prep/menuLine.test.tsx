/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { clearMedia, DURING, MANILA, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { fixturePrepClient } from '@/v3/prep/fixtures/client';
import type { MenuItem } from '@/v3/ui';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { openEditorOn, rowMenu, type as typeInEditor, world } from '../../__fixtures__/cardsDraft';
import { EIGHT, NINE, Prepped, type PrepProps } from '../../__fixtures__/prepHarness';
import { fixtureActions } from '../../fixtures/data';
import { ServiceWorkspace } from '../../ServiceWorkspace';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Issue 309: "Change start time" in the More menu opens the prep sheet of issue 543. */

const PLANNER: MenuItem[] = [
  { id: 'pdf', label: 'Export PDF' },
  { id: 'history', label: 'Version history' },
  { id: 'duplicate', label: 'Duplicate', separatorBefore: true },
  { id: 'propagate', label: 'Copy rows to another service' },
  { id: 'delete', label: 'Delete service', danger: true },
];
const LINE = /^Change start time/;

const tick = (ms = 40) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
function show({ w = world(), ...props }: Partial<PrepProps> = {}) {
  const rock = fixturePrepClient({ start: EIGHT, event: NINE });
  render(<Prepped w={w} rock={rock} moreItems={PLANNER} {...props} />);
  return { w, rock };
}
/** Beside the day's other services, so that compare can be chosen. */
function Compared({ plan }: { plan: ServicePlan }) {
  const [client] = useState(() => fixturePrepClient({ start: EIGHT, event: NINE }));
  const compare = useCompareSet({ plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
  return (
    <ServiceWorkspace
      title="Sunday Service"
      time="9:00 AM"
      sub="Sun 13 Dec · Manila"
      campus="Manila"
      offline={false}
      plan={plan}
      actions={fixtureActions(plan)}
      moreItems={PLANNER}
      compare={compare}
      prep={{ event: NINE, dateKey: '2026-12-13', client }}
    />
  );
}
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
const line = () => screen.queryByRole('menuitem', { name: LINE });
const sheet = () => screen.queryByRole('dialog', { name: 'Prep start time' });

beforeAll(() => {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect;
});
beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  mockMedia();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  clearMedia();
  jest.restoreAllMocks();
  await waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined());
  await tick(30);
});

it('sits after Duplicate, and a time saved from it is the prep start, with Undo', async () => {
  const { rock } = show();
  openMenu();
  const labels = screen.getAllByRole('menuitem').map((item) => item.textContent);
  expect(labels).toEqual(['Export PDF', 'Reorder activities', 'Version history', 'Duplicate', 'Change start time', 'Copy rows to another service', 'Delete service']);
  fireEvent.click(line()!);
  await tick();
  fireEvent.change(within(sheet()!).getByLabelText(/^Prep starts/), { target: { value: '07:30' } });
  fireEvent.click(within(sheet()!).getByRole('button', { name: 'Save' }));
  await tick();
  expect(sheet()).toBeNull();
  expect(rock.held()).toBe('7:30:00 AM');
  fireEvent.click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
  await tick();
  expect(rock.held()).toBeNull();
});

it('needs a connection, and says so', () => {
  show({ offline: true });
  openMenu();
  expect(line()).toHaveTextContent('Change start time Needs a connection');
  expect(line()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(line()!);
  expect(sheet()).toBeNull();
});

it('in the Table waits for Save while changes are not stored', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  openMenu();
  expect(line()).not.toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  const box = () => screen.getByRole('textbox', { name: 'Duration, All-In Huddle' });
  const cell = box().closest<HTMLElement>('td')!;
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  fireEvent.change(box(), { target: { value: '20' } });
  fireEvent.keyDown(box(), { key: 'Enter' });
  openMenu();
  expect(line()).toHaveTextContent('Change start time Save first');
  fireEvent.click(line()!);
  expect(sheet()).toBeNull();
});

it('over an editor with a change asks the released question first', async () => {
  show();
  openEditorOn('MC1');
  typeInEditor('Title', 'MC1 and welcome');
  openMenu();
  fireEvent.click(line()!);
  await tick();
  expect(sheet()).toBeNull();
  expect(screen.getByRole('dialog', { name: /Save changes to MC1/ })).toBeInTheDocument();
});

describe('is not there', () => {
  it('for a viewer', () => {
    show({ w: world({ canEdit: false }) });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('while a running service is only read', () => {
    show({ live: { phase: 'running', schedule: MANILA, clock: DURING, readFirst: true, editing: false, setEditing: () => undefined } });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('on a template', () => {
    const schedule = { ...MANILA, dateKey: null, template: true };
    show({ event: null, dateKey: null, live: { phase: 'template', schedule, clock: null, readFirst: false, editing: false, setEditing: () => undefined } });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('in compare, which has no prep sheet, and it is back after', async () => {
    const plan = sourcePlan(true);
    render(<Compared plan={plan} />);
    await dayBar();
    pressCompare('11:00 AM');
    await screen.findByRole('region', { name: 'Compare' });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    pressCompare('11:00 AM', false);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Compare' })).toBeNull());
    openMenu();
    expect(line()).toBeInTheDocument();
  });

  it('while moved rows wait for Save', async () => {
    show();
    rowMenu('MC1', 'Move down');
    await tick();
    expect(document.querySelector('[data-state="reorder"]')).not.toBeNull();
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
  });
});
