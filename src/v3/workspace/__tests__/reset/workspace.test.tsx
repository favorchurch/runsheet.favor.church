/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { clearMedia, DURING, MANILA, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import type { MenuItem } from '@/v3/ui';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { openEditorOn, press, rowMenu, Screen, titles, type as typeInEditor, world, type ScreenProps } from '../../__fixtures__/cardsDraft';
import { retime } from '../../model';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
configure({ asyncUtilTimeout: 8000 });

/* Issue 309: Reset to template on the workspace, over a made-up server. The reset's own modules are read in each test,
 * so one that is missing fails the test and not the file. */
const modules = () => ({
  ...jest.requireActual('@/v3/reset/fixtures/fakeServer'),
  ...jest.requireActual('@/v3/reset/fixtures/rows'),
  ...jest.requireActual('@/v3/reset/ResetSheet'),
  ...jest.requireActual('@/v3/reset/useReset'),
});
type Server = ReturnType<typeof modules>;

const MENU: MenuItem[] = [
  { id: 'pdf', label: 'Export PDF' },
  { id: 'history', label: 'Version history' },
  { id: 'duplicate', label: 'Duplicate', separatorBefore: true },
  { id: 'propagate', label: 'Copy rows to another service' },
  { id: 'delete', label: 'Delete service', danger: true, separatorBefore: true },
];

interface Options extends ScreenProps {
  server?: Record<string, unknown>;
  isTemplate?: boolean;
  withCompare?: boolean;
  running?: boolean;
}

function Page({ w, server, isTemplate = false, withCompare = false, running = false, offline = false, ...props }: Omit<Options, 'server'> & { w: ReturnType<typeof world>; server: Server }) {
  const { ResetContext, ResetSheet, readAt, useReset } = modules();
  const [{ rows, reads }, setRead] = useState(() => ({ rows: server.rows(), reads: 0 }));
  const plan = useMemo(() => ({ ...w.plan, name: 'MNL Sunday Service // December 13, 2026 // 9AM', sectionsEnabled: true as const, loadedAt: readAt(w.plan.loadedAt, reads), activities: retime(rows, w.plan.serviceStartMinutes) }), [w, rows, reads, readAt]);
  const [unsaved, setUnsaved] = useState(false);
  const compare = useCompareSet({ plan, api: useMemo(() => fixtureServiceApi(), []), now: FIXTURE_NOW, offline: false });
  const { reset } = useReset({ channelId: plan.channelId, connect: () => server.client, enabled: plan.canEdit && !isTemplate, offline, unsaved, onChanged: () => setRead((was) => ({ rows: server.rows(), reads: was.reads + 1 })) });
  return (
    <ResetContext.Provider value={reset}>
      <Screen world={w} plan={plan} moreItems={MENU} offline={offline} onDraftChange={setUnsaved} compare={withCompare ? compare : undefined} {...props} />
      {reset ? <ResetSheet reset={reset} live={running} now={FIXTURE_NOW} /> : null}
    </ResetContext.Provider>
  );
}

function show({ server: options, ...props }: Options = {}, w = world()) {
  const { fakeResetServer, templateRows } = modules();
  const server: Server = fakeResetServer({ rows: w.plan.activities, template: { name: 'Sunday Service', rows: templateRows(w.plan.activities[0]) }, ...options });
  const view = render(<Page w={w} server={server} {...props} />);
  return { w, server, view, again: () => render(<Page w={w} server={server} {...props} />) };
}

const known = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 1200)));
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
const closeMenu = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
const line = () => screen.queryByRole('menuitem', { name: /^Reset to template/ });
/** Opens the menu once it is known whether there is a template. */
const untilOffered = async () => {
  await known();
  openMenu();
  expect(line()).toBeInTheDocument();
};
const dialog = (name: string | RegExp = 'Reset to template?') => screen.findByRole('dialog', { name });
const button = (within_: HTMLElement, name: string) => within(within_).getByRole('button', { name });
const openSheet = async () => {
  await untilOffered();
  fireEvent.click(line()!);
  const sheet = await dialog();
  await within(sheet).findByText('Replaced');
  return sheet;
};
const resetNow = async () => {
  const sheet = await openSheet();
  fireEvent.click(button(sheet, 'Reset to template'));
};
const pressUndo = async () => {
  // The closed sheet has left the browser's history by the time a person gets to Undo.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  fireEvent.click(within(toast()!).getByRole('button', { name: 'Undo' }));
};
const toast = () => document.querySelector<HTMLElement>('.v3-toast');

/** A Save that stored its fields, so that Undo has a step for each. */
const saved: ReturnType<typeof world>['host']['send'] = async (input) => ({
  status: 'saved',
  items: input.fields.map((f) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
  conflicts: [],
  newIds: {},
  changes: input.fields.map((f) => ({ kind: 'field', itemId: f.itemId, field: f.field, fieldKind: 'title', before: f.baseValue ?? '', after: f.value, title: '' })),
  history: { recorded: true },
});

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
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
});

it('sits in the last group, above Delete service', async () => {
  show();
  await untilOffered();
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent).slice(-3)).toEqual(['Copy rows to another service', 'Reset to template', 'Delete service']);
  const last = [...screen.getByRole('menu').children].map((el) => (el.tagName === 'HR' ? '-' : el.textContent));
  expect(last.slice(-3)).toEqual(['-', 'Reset to template', 'Delete service']);
});

it('names the template, what goes and what stays, with the focus on Cancel', async () => {
  show();
  const sheet = await openSheet();
  expect(sheet).toHaveTextContent('Sunday Service18 activities · updated 2 Dec');
  expect(sheet).toHaveTextContent('ReplacedAll 13 activities, with their people, songs and notes');
  expect(sheet).toHaveTextContent('KeptStart time, key roles, roster and preacher notes');
  expect(sheet).toHaveTextContent('You can undo this from version history.');
  expect(sheet).not.toHaveTextContent('live');
  expect(button(sheet, 'Cancel')).toHaveFocus();
  expect(button(sheet, 'Reset to template')).toHaveClass('v3-btn-danger');
});

it('warns while the service is live, and names who is editing', async () => {
  show({ running: true, server: { editing: { name: 'Paolo Reyes', activity: 'Sermon' } } });
  const sheet = await openSheet();
  expect(sheet).toHaveTextContent('This service is live. Everyone sees the change at once.');
  expect(sheet).toHaveTextContent('Paolo Reyes is editing Sermon. Reset when they are done.');
  expect(button(sheet, 'Reset to template')).toBeDisabled();
});

it('cannot be closed while it works, then shows the template’s rows with Undo', async () => {
  const { server, w } = show({ server: { delayMs: 60 } });
  await resetNow();
  const sheet = await dialog();
  expect(button(sheet, 'Resetting')).toHaveAttribute('aria-busy', 'true');
  expect(button(sheet, 'Cancel')).toBeDisabled();
  expect(button(sheet, 'Close')).toBeDisabled();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Reset to template?' })).toBeInTheDocument();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(titles()).toHaveLength(18);
  // Nothing went through the page's own saves, so no offer for the day's other services comes of it.
  expect(w.requests()).toBe(0);
  await pressUndo();
  await waitFor(() => expect(toast()).toHaveTextContent('Your runsheet is back as it was.'));
  expect(titles()).toHaveLength(13);
  expect(server.rows().map((row: { titleText: string }) => row.titleText)).toEqual(w.plan.activities.map((row) => row.titleText));
});

it('the page’s Undo forgets the steps on rows that are gone', async () => {
  const { w } = show();
  w.send.mockImplementation(saved);
  openEditorOn('MC1');
  typeInEditor('Title', 'MC1 and welcome');
  await act(async () => press('Save'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  const undo = within(document.querySelector<HTMLElement>('.v3-wsbar')!).getByRole('button', { name: 'Undo' });
  expect(undo.getAttribute('aria-disabled') === 'true' || (undo as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  expect(w.fieldSave).not.toHaveBeenCalled();
});

it('failed with nothing changed says so and can be sent again', async () => {
  show({ server: { next: 'refuse' } });
  await resetNow();
  const sheet = await dialog();
  await waitFor(() => expect(sheet).toHaveTextContent('Could not reset. Nothing was changed. Try again.'));
  expect(titles()).toHaveLength(13);
  fireEvent.click(button(sheet, 'Reset to template'));
  await waitFor(() => expect(titles()).toHaveLength(18));
});

it('stopped part way is there again after a reload, and Put it back returns the runsheet', async () => {
  const { view, again } = show({ server: { next: 'stop' } });
  await resetNow();
  let sheet = await dialog('Reset stopped part way');
  expect(sheet).toHaveTextContent('Rock stopped answering. Some activities are from the template and some are yours.');
  expect(sheet).toHaveTextContent('Put it back returns your 13 activities. Try again finishes the reset.');
  expect(sheet).toContainElement(document.activeElement as HTMLElement);
  view.unmount();
  again();
  expect(screen.queryByRole('dialog')).toBeNull();
  sheet = await dialog('Reset stopped part way');
  await waitFor(() => expect(sheet).toHaveTextContent('returns your 13 activities'));
  fireEvent.click(button(sheet, 'Put it back'));
  await waitFor(() => expect(toast()).toHaveTextContent('Your runsheet is back as it was.'));
  expect(titles()).toHaveLength(13);
}, 30_000);

it('Undo after a change shows it, and puts back only once confirmed', async () => {
  const { server } = show();
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  server.rename(server.rows()[0].id, 'Huddle and prayer');
  await pressUndo();
  const sheet = await dialog('Put the runsheet back?');
  expect(within(await within(sheet).findByRole('list', { name: 'Changed since then' })).getByRole('listitem')).toHaveTextContent('Changed: Huddle and prayer');
  expect(server.rows()).toHaveLength(18);
  fireEvent.click(button(sheet, 'Put it back'));
  await waitFor(() => expect(titles()).toHaveLength(13));
});

it('waits for a save on its way, and holds Undo and new saves back until it is over', async () => {
  const { w, server } = show({ server: { delayMs: 60 } });
  w.send.mockImplementation(saved);
  openEditorOn('MC1');
  typeInEditor('Title', 'MC1 and welcome');
  await act(async () => press('Save'));
  // A second step, so that one is left for Undo while the first is taken back.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  openEditorOn('MC2');
  typeInEditor('Title', 'MC2 and giving');
  await act(async () => press('Save'));
  const undo = () => within(document.querySelector<HTMLElement>('.v3-wsbar')!).getByRole<HTMLButtonElement>('button', { name: 'Undo' });
  const off = () => undo().disabled || undo().getAttribute('aria-disabled') === 'true';
  await waitFor(() => expect(off()).toBe(false));
  let answer: () => void = () => undefined;
  w.fieldSave.mockImplementation((r) => new Promise((resolve) => (answer = () => resolve({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false } }))));
  await act(async () => fireEvent.click(undo()));
  const start = jest.spyOn(server.client, 'start');
  await resetNow();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
  expect(w.fieldSave).toHaveBeenCalledTimes(1);
  expect(start).not.toHaveBeenCalled();
  expect(off()).toBe(true);
  await act(async () => answer());
  await waitFor(() => expect(start).toHaveBeenCalled());
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  expect(w.fieldSave).toHaveBeenCalledTimes(1);
});

it('Undo in the message asks about unsaved changes first', async () => {
  const { server } = show();
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  // The closed sheet has left the browser's history by the time a person opens an activity.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  openEditorOn('MC1');
  typeInEditor('Title', 'MC1 and welcome');
  const back = jest.spyOn(server.client, 'previewPutBack');
  await pressUndo();
  expect(await dialog(/Save changes to MC1/)).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Put the runsheet back?' })).toBeNull();
  expect(back).not.toHaveBeenCalled();
  expect(server.rows()).toHaveLength(18);
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
});

it('activities that are not as they were saved are named, and it is no success', async () => {
  const { server } = show();
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  server.setNext('differ');
  await pressUndo();
  const sheet = await dialog('Not everything is as it was');
  expect(within(within(sheet).getByRole('list', { name: 'Not as they were saved' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Runsheet Huddle']);
  expect(document.body).not.toHaveTextContent('Your runsheet is back as it was.');
});

it('Undo while someone is editing says what they can lose', async () => {
  const { server } = show();
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  server.setEditing({ name: 'Paolo Reyes', activity: 'Sermon' });
  await pressUndo();
  const sheet = await dialog('Put the runsheet back?');
  await waitFor(() => expect(sheet).toHaveTextContent('Paolo Reyes is editing Sermon. What they save can be lost.'));
  expect(server.rows()).toHaveLength(18);
});

it('section ends and the start time read as the template’s rows and the start give them', async () => {
  show({ server: { template: { name: 'Sunday Service', rows: modules().sectionTemplateRows() } } });
  await resetNow();
  await waitFor(() => expect(toast()).toHaveTextContent('Reset to Sunday Service.'));
  const rows = [...screen.getByRole('list', { name: 'Service flow' }).querySelectorAll<HTMLElement>(':scope > li')];
  expect(rows[0]).toHaveTextContent('Pre-service');
  expect(rows[1]).toHaveTextContent('8:00');
  expect(rows.find((row) => row.textContent?.includes('Fast Songs'))).toHaveTextContent(/9:15/);
});

describe('the line in the menu', () => {
  it('needs a connection', async () => {
    show({ offline: true });
    openMenu();
    expect(line()).toHaveTextContent('Reset to template Needs a connection');
    expect(line()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(line()!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('waits for Save while Table changes are not stored', async () => {
    show();
    await untilOffered();
    closeMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const box = () => screen.getByRole('textbox', { name: 'Duration, All-In Huddle' });
    const cell = box().closest<HTMLElement>('td')!;
    act(() => cell.focus());
    fireEvent.keyDown(cell, { key: 'F2' });
    fireEvent.change(box(), { target: { value: '20' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    openMenu();
    expect(line()).toHaveTextContent('Reset to template Save first');
    fireEvent.click(line()!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('over an editor with a change asks the released question first', async () => {
    show();
    await untilOffered();
    closeMenu();
    openEditorOn('MC1');
    typeInEditor('Title', 'MC1 and welcome');
    openMenu();
    fireEvent.click(line()!);
    expect(await dialog(/Save changes to MC1/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Reset to template?' })).toBeNull();
  });

  it.each<[string, () => void]>([
    ['for a viewer', () => show({}, world({ canEdit: false }))],
    ['on a template', () => show({ isTemplate: true })],
    ['without a default template', () => show({ server: { template: null } })],
    ['while a running service is only read', () => show({ live: { phase: 'running', schedule: MANILA, clock: DURING, readFirst: true, editing: false, setEditing: () => undefined } })],
  ])('is not there %s', async (_who, scene) => {
    scene();
    await known();
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('is not there in compare, and not while rows are being moved', async () => {
    show({ withCompare: true });
    await untilOffered();
    closeMenu();
    await dayBar();
    pressCompare('11:00 AM');
    await screen.findByRole('region', { name: 'Compare' });
    openMenu();
    expect(line()).toBeNull();
    closeMenu();
    pressCompare('11:00 AM', false);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Compare' })).toBeNull());
    rowMenu('MC1', 'Move down');
    await waitFor(() => expect(document.querySelector('[data-state="reorder"]')).not.toBeNull());
    openMenu();
    expect(line()).toBeNull();
  });
});
