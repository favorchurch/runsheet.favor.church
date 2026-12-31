/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { EditorServices } from '@/v3/editor/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { SearchPopover } from '@/v3/editor/SearchPopover';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { Harness, barText, clearMedia, draftSend, keepingDevice, pressSave, sentCells } from '../__fixtures__/harness';
import { VIEW_ONLY_HINT } from '../layout';

/*
 * Issue 351, People editing in a cell (HANDOFF 4: P1 to P5). The cell opens the Timeline's chips and Rock search in a
 * popover (a sheet on phones); every change joins the draft like any cell (runsheet 542) and undoes as one step.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const NAMES = ['Mara Santos', 'Paolo Reyes', 'Pat Lim', 'Liza Ramos', 'Hannah Lim'];
const searchPeople = jest.fn<ReturnType<NonNullable<EditorServices['searchPeople']>>, [string]>(async (query) =>
  NAMES.filter((name) => name.toLowerCase().includes(query.toLowerCase())).map((name, index) => ({ id: index + 1, name })),
);
const services: EditorServices = { searchPeople };

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const cellAt = (row: number) => grid().querySelector('[data-cell="' + row + ':2"]') as HTMLElement;
const huddle = () => cellAt(0);
const picker = () => screen.getByRole('dialog', { name: /^People, / });
const searchBox = () => within(picker()).getByRole('searchbox', { name: 'Search people in Rock' });
const type = (el: HTMLElement, text: string) => fireEvent.change(el, { target: { value: text } });
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key: k, ...init });
const open = (el: HTMLElement) => {
  fireEvent.click(el);
  key(el, 'F2');
};
/** Presses the bar's Save, then the People column as it was sent. */
const savedPeople = async (send: jest.Mock) => {
  await pressSave();
  return sentCells(send)
    .filter((cell) => cell.field === 'PLATFORM')
    .map((cell) => cell.value);
};
const ONE = '1 change not saved';
const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));

/** The plan as Rock loads it: every field is in `fields`, the person columns as stored (a guest carries its "(guest)"). */
function loaded(plan: ServicePlan): ServicePlan {
  return { ...plan, activities: plan.activities.map((activity) => ({ ...activity, fields: { ...activity.fields, ...Object.fromEntries(activity.people.map((cell) => [cell.key, cell.names.join(', ')])) } })) };
}
const PLAN = loaded(fixturePlan({ canEdit: true }));

/** A plan with a second person column, so the picker has two labelled rows. */
function twoRoles(): ServicePlan {
  const base = fixturePlan({ canEdit: true });
  return loaded({
    ...base,
    columns: [...base.columns, { key: 'HOST', name: 'Host', kind: 'person' }],
    activities: base.activities.map((activity) => ({ ...activity, people: [...activity.people, { key: 'HOST', label: 'Host', names: activity.id === 1 ? ['Hannah Lim'] : [] }] })),
  });
}

beforeEach(() => {
  searchPeople.mockClear();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(async () => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
  cleanup();
  await settle();
});

describe('P1 the People cell opens one labelled chip row per person column', () => {
  it('shows the column under the Timeline label with its chips, Rock search and no title, close button, Done or Saved footer', () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    const dialog = picker();
    expect(dialog).toHaveAccessibleName('People, Runsheet Huddle');
    // Rock calls its column "Anchor / Preacher"; the picker says "Anchor" (G3).
    expect(within(dialog).getByText('Anchor')).toBeInTheDocument();
    expect(dialog.querySelectorAll('.v3-bk-prole')).toHaveLength(1);
    expect(within(dialog).getByText('Mara Santos')).toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
    expect(within(dialog).queryByRole('heading')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /close|done/i })).toBeNull();
    expect(dialog.querySelector('header, footer')).toBeNull();
    expect(dialog).not.toHaveTextContent(/Done|Saved/);
  });

  it('lists a row for every person column of the activity, each with its own label', () => {
    render(<Harness services={services} plan={twoRoles()} />);
    open(huddle());
    const rows = picker().querySelectorAll('.v3-bk-prole');
    expect([...rows].map((row) => row.querySelector('.v3-lab span')?.textContent)).toEqual(['Anchor', 'Host']);
    expect(within(rows[1] as HTMLElement).getByText('Hannah Lim')).toBeInTheDocument();
  });

  it('shows everyone on the activity in the cell, guests marked, and "None" when no one is named', () => {
    render(<Harness plan={PLAN} services={services} />);
    expect(huddle()).toHaveTextContent('Mara Santos');
    expect(cellAt(2)).toHaveTextContent('None');
  });
});

describe('P2 Rock search, Enter, guests and duplicates', () => {
  it('does not search before 2 letters and says how many are needed', async () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    expect(within(picker()).getByText('Type at least 2 letters.')).toBeInTheDocument();
    type(searchBox(), 'P');
    await settle();
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(searchPeople).not.toHaveBeenCalled();
  });

  it('adds the top Rock match with Enter, and Save sends the column with them in it', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Pa');
    await waitFor(() => expect(within(picker()).getByRole('button', { name: 'Paolo Reyes' })).toBeInTheDocument());
    key(searchBox(), 'Enter');
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Paolo Reyes'));
    // The search closes and Add person takes focus, ready for the next one.
    expect(within(picker()).getByRole('button', { name: 'Add person' })).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
    expect(await savedPeople(send)).toEqual(['Mara Santos, Paolo Reyes']);
  });

  it('adds the top match when Enter comes before the answer does', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Pa');
    key(searchBox(), 'Enter');
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Paolo Reyes'));
    expect(await savedPeople(send)).toEqual(['Mara Santos, Paolo Reyes']);
  });

  it('never adds a guest with Enter: with no Rock match, Enter does nothing', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Zed Quill');
    await waitFor(() => expect(within(picker()).getByText(/No matches/)).toBeInTheDocument());
    key(searchBox(), 'Enter');
    await settle();
    expect(barText()).toBe('');
    expect(within(picker()).getByRole('searchbox')).toBeInTheDocument();
  });

  it('offers "Add X as a guest" and stores them as "X (guest)"', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Zed Quill');
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Add “Zed Quill” as a guest' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Zed Quill (guest)'));
    expect(within(picker()).getByRole('button', { name: 'Zed Quill is a guest' })).toHaveAttribute('aria-pressed', 'true');
    expect(await savedPeople(send)).toEqual(['Mara Santos, Zed Quill (guest)']);
  });

  it('skips someone already on the column, as a person or as a guest', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Mara');
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Mara Santos' }));
    await settle();
    expect(barText()).toBe('');
    expect(within(picker()).getAllByText('Mara Santos')).toHaveLength(1);
    // A guest of the same name is the same person: still skipped.
    fireEvent.click(within(picker()).getByRole('button', { name: 'Mara Santos is a guest' }));
    fireEvent.click(within(picker()).getByRole('button', { name: 'Add person' }));
    type(searchBox(), 'Mara');
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Mara Santos' }));
    await settle();
    expect(await savedPeople(send)).toEqual(['Mara Santos (guest)']);
  });

  it('switches a chip between person and guest with one word, and back', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    const guest = () => within(picker()).getByRole('button', { name: 'Mara Santos is a guest' });
    expect(guest()).toHaveAttribute('aria-pressed', 'false');
    expect(guest()).toHaveTextContent('Guest');
    fireEvent.click(guest());
    expect(guest()).toHaveAttribute('aria-pressed', 'true');
    expect(huddle()).toHaveTextContent('Mara Santos (guest)');
    expect(barText()).toBe(ONE);
    fireEvent.click(guest());
    expect(guest()).toHaveAttribute('aria-pressed', 'false');
    expect(huddle()).not.toHaveTextContent('(guest)');
    // Back to what is stored: there is nothing to save.
    expect(barText()).toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('removes a chip, and Save sends the column without them', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(cellAt(5));
    fireEvent.click(within(picker()).getByRole('button', { name: 'Remove Ana Lopez' }));
    expect(await savedPeople(send)).toEqual(['Carlo Mendoza']);
  });

  it('puts a key typed on the selected cell in the search box', async () => {
    render(<Harness plan={PLAN} services={services} />);
    fireEvent.click(huddle());
    key(huddle(), 'p');
    expect(searchBox()).toHaveValue('p');
  });

  it('empties the cell with Delete, and Undo brings everyone back', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    fireEvent.click(huddle());
    key(huddle(), 'Delete');
    expect(huddle()).toHaveTextContent('None');
    expect(barText()).toBe(ONE);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos'));
    expect(barText()).toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('undoes a person added in the open picker as one step', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Pa');
    await within(picker()).findByRole('button', { name: 'Paolo Reyes' });
    key(searchBox(), 'Enter');
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Paolo Reyes'));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos'));
    expect(huddle()).not.toHaveTextContent('Paolo');
  });
});

describe('P2 names that the column cannot hold as typed', () => {
  it('keeps a typed guest name with a comma as one chip, without the comma, and never doubles "(guest)"', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Lopez, Ana');
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Add “Lopez, Ana” as a guest' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Lopez Ana (guest)'));
    fireEvent.click(within(picker()).getByRole('button', { name: 'Add person' }));
    type(searchBox(), 'Zed (guest)');
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Add “Zed (guest)” as a guest' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Lopez Ana (guest), Zed (guest)'));
    expect(await savedPeople(send)).toEqual(['Mara Santos, Lopez Ana (guest), Zed (guest)']);
  });
});

describe('P2 Enter and the answer it waits for', () => {
  const deferred = () => {
    let resolve!: (names: Array<{ id: number; name: string }>) => void;
    const promise = new Promise<Array<{ id: number; name: string }>>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  };

  it('adds the top match of the typed text, never the top match of an older answer', async () => {
    const send = draftSend();
    const first = deferred();
    const second = deferred();
    searchPeople.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Pa');
    await waitFor(() => expect(searchPeople).toHaveBeenCalledTimes(1));
    await act(async () => first.resolve([{ id: 2, name: 'Paolo Reyes' }]));
    await within(picker()).findByRole('button', { name: 'Paolo Reyes' });
    type(searchBox(), 'Pat');
    key(searchBox(), 'Enter');
    await waitFor(() => expect(searchPeople).toHaveBeenCalledTimes(2));
    await settle();
    expect(barText()).toBe('');
    await act(async () => second.resolve([{ id: 3, name: 'Pat Lim' }]));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Pat Lim'));
    expect(await savedPeople(send)).toEqual(['Mara Santos, Pat Lim']);
  });

  it('forgets an Enter pressed before the answer when more is typed', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'Pa');
    key(searchBox(), 'Enter');
    type(searchBox(), 'Pao');
    await within(picker()).findByRole('button', { name: 'Paolo Reyes' });
    await settle();
    expect(barText()).toBe('');
  });

  it('does nothing on Enter before 2 letters, or for the Enter that ends an input method composition', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} />);
    open(huddle());
    type(searchBox(), 'P');
    key(searchBox(), 'Enter');
    type(searchBox(), 'Pa');
    await within(picker()).findByRole('button', { name: 'Paolo Reyes' });
    key(searchBox(), 'Enter', { keyCode: 229 });
    await settle();
    expect(barText()).toBe('');
  });

  it('is only for the People picker: the Timeline searches do not add on Enter', async () => {
    const onPick = jest.fn();
    render(<SearchPopover label="Songs" placeholder="Title" search={async () => [{ id: 's1', label: 'Even Here' }]} onPick={onPick} onClose={jest.fn()} />);
    const box = screen.getByRole('searchbox', { name: 'Songs' });
    type(box, 'Ev');
    await screen.findByRole('button', { name: 'Even Here' });
    key(box, 'Enter');
    await settle();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('P2 closing the picker cancels a search that is still on its way', () => {
  /** A search whose answer the test releases by hand, after the popover has gone through the 250 ms wait. */
  function deferred() {
    let release: (options: { id: string; label: string }[]) => void = () => undefined;
    const search = jest.fn(() => new Promise<{ id: string; label: string }[]>((resolve) => (release = resolve)));
    return { search, release: (options: { id: string; label: string }[]) => act(async () => release(options)) };
  }
  const pending = async (onClose = jest.fn()) => {
    const later = deferred();
    const onPick = jest.fn();
    const view = render(<SearchPopover label="People" placeholder="Name" minChars={2} enterPicks search={later.search} onPick={onPick} onClose={onClose} />);
    const box = screen.getByRole('searchbox', { name: 'People' });
    type(box, 'Pa');
    await waitFor(() => expect(later.search).toHaveBeenCalledTimes(1));
    key(box, 'Enter');
    return { ...later, onPick, onClose, box, view };
  };

  it('does not add the top match when Escape closed the picker before the answer came', async () => {
    const { box, release, onPick, onClose } = await pending();
    key(box, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    await release([{ id: 'p1', label: 'Paolo Reyes' }]);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('does not add the top match when a click outside closed the picker before the answer came', async () => {
    const { release, onPick, onClose } = await pending();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
    await release([{ id: 'p1', label: 'Paolo Reyes' }]);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('does not add the top match when the picker went away before the answer came', async () => {
    const { view, release, onPick } = await pending();
    view.unmount();
    await release([{ id: 'p1', label: 'Paolo Reyes' }]);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('still adds the top match when Enter waits and the picker stays open', async () => {
    const { release, onPick } = await pending();
    await release([{ id: 'p1', label: 'Paolo Reyes' }]);
    expect(onPick).toHaveBeenCalledWith({ id: 'p1', label: 'Paolo Reyes' });
  });
});

describe('P1 columns and marks', () => {
  it('empties every person column with one Delete, and one Undo brings them all back', async () => {
    const send = draftSend();
    render(<Harness plan={twoRoles()} services={services} send={send} />);
    fireEvent.click(huddle());
    key(huddle(), 'Delete');
    expect(huddle()).toHaveTextContent('None');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(huddle()).toHaveTextContent('Mara Santos, Hannah Lim'));
  });

  it('says the worst mark of the cell: a column that did not save wins over one that was stored', async () => {
    const send = draftSend();
    send.mockImplementationOnce(async (input) => {
      const all = stored(input) as Extract<SaveDraftResult, { items: unknown }>;
      return { ...all, status: 'partial', items: all.items.map((item) => (item.target.kind === 'field' && item.target.field === 'HOST' ? { ...item, state: 'not-stored' as const } : item)) };
    });
    render(<Harness plan={twoRoles()} services={services} send={send} />);
    open(huddle());
    fireEvent.click(within(picker()).getByRole('button', { name: 'Mara Santos is a guest' }));
    fireEvent.click(within(picker()).getByRole('button', { name: 'Hannah Lim is a guest' }));
    await pressSave();
    expect(huddle()).toHaveTextContent('Not saved');
    expect(huddle()).toHaveClass('v3-dm-bad');
    expect(huddle()).not.toHaveClass('v3-dm-changed');
  });

  it('opens nothing for an activity with no person column', () => {
    const plan = loaded(fixturePlan({ canEdit: true }));
    render(<Harness plan={{ ...plan, activities: plan.activities.map((activity) => ({ ...activity, people: [] })) }} services={services} />);
    open(huddle());
    expect(screen.queryByRole('dialog', { name: /^People, / })).toBeNull();
    expect(huddle()).toHaveAttribute('data-selected');
  });

  it('ignores a key typed while the picker is already open', () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    key(searchBox(), 'x');
    expect(picker()).toBeInTheDocument();
    expect(searchBox()).toHaveValue('');
  });
});

describe('P2 Rock search answers', () => {
  it('says it is searching while Rock has not answered, and that it did not work when it fails', async () => {
    searchPeople.mockImplementationOnce(() => new Promise(() => undefined));
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    type(searchBox(), 'Pa');
    expect(await within(picker()).findByText('Searching')).toBeInTheDocument();
    await waitFor(() => expect(searchPeople).toHaveBeenCalledTimes(1));
    searchPeople.mockRejectedValueOnce(new Error('down'));
    type(searchBox(), 'Pao');
    expect(await within(picker()).findByText('Search did not work. Check your connection and try again.')).toBeInTheDocument();
    key(searchBox(), 'Enter');
    await settle();
    expect(huddle()).not.toHaveTextContent('Paolo');
  });
});

describe('P3 offline', () => {
  it('disables search and says why, and does not ask Rock', () => {
    render(<Harness plan={PLAN} services={services} offline />);
    open(huddle());
    expect(within(picker()).getByRole('button', { name: 'Add person' })).toBeDisabled();
    expect(within(picker()).getByText('People search needs a connection.')).toBeInTheDocument();
    expect(within(picker()).getByText('Offline')).toBeInTheDocument();
    expect(within(picker()).queryByRole('searchbox')).toBeNull();
    expect(searchPeople).not.toHaveBeenCalled();
  });

  it('still lets chips be switched and removed: the change is kept on this device', async () => {
    const send = draftSend();
    render(<Harness plan={PLAN} services={services} send={send} device={keepingDevice()} offline />);
    // Nothing is changed before the device copy has been read.
    await settle();
    open(huddle());
    fireEvent.click(within(picker()).getByRole('button', { name: 'Mara Santos is a guest' }));
    expect(huddle()).toHaveTextContent('Mara Santos (guest)');
    await waitFor(() => expect(barText()).toBe('1 change · offline, kept on this device'));
  });
});

describe('P4 closing', () => {
  it('closes with Escape: the cell stays selected and gets focus back', () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    key(searchBox(), 'Escape');
    // The first Escape closes the search; the second closes the picker.
    key(picker(), 'Escape');
    expect(screen.queryByRole('dialog', { name: /^People, / })).toBeNull();
    expect(huddle()).toHaveAttribute('data-selected');
    expect(huddle()).not.toHaveAttribute('data-editing');
    expect(huddle()).toHaveFocus();
  });

  it('closes on a click outside the grid and the picker, but not on one inside it', () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    fireEvent.pointerDown(within(picker()).getByText('Anchor'));
    expect(picker()).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog', { name: /^People, / })).toBeNull();
    expect(huddle()).not.toHaveAttribute('data-editing');
  });

  it('closes on a click on another cell, which opens there', () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    fireEvent.click(cellAt(1));
    expect(screen.getByRole('dialog', { name: 'People, All-In Huddle' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog', { name: /^People, / })).toHaveLength(1);
  });

  it('closes with Back and stays on Bulk edit', async () => {
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    expect(window.history.state).toEqual(expect.objectContaining({ v3BulkCell: true }));
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.queryByRole('dialog', { name: /^People, / })).toBeNull();
    expect(grid()).toBeInTheDocument();
  });

  it('is an anchored popover from 600 up and a bottom sheet on phones up to 599', () => {
    const media = (sheet: boolean) => {
      window.matchMedia = ((query: string) => ({ matches: /min-width: 600px/.test(query) ? !sheet : false, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn() })) as never;
    };
    media(false);
    const { unmount } = render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    expect(picker().style.top).not.toBe('');
    expect(picker().style.left).not.toBe('');
    unmount();
    cleanup();
    media(true);
    render(<Harness plan={PLAN} services={services} />);
    open(huddle());
    expect(picker().style.top).toBe('');
    const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');
    expect(css).toMatch(/@media \(max-width: 599px\) \{\s*\.v3 \.v3-bk-people \{[^}]*bottom: 0;[^}]*border-radius: var\(--r2\) var\(--r2\) 0 0;/);
  });
});

describe('P5 labels and the old hint', () => {
  it('has no "People are edited in the timeline" toast or hint, and no People words in the footer note', () => {
    render(<Harness plan={PLAN} services={services} />);
    fireEvent.click(huddle());
    key(huddle(), 'F2');
    expect(screen.queryByText('People are edited in the timeline.')).toBeNull();
    expect(VIEW_ONLY_HINT).not.toHaveProperty('people');
    expect(screen.getByText('Same plan as Cards. Nothing is stored until you save.')).toBeInTheDocument();
    expect(screen.queryByText(/People, songs/)).toBeNull();
  });

  it('shows editors no "View only" label on the People column', () => {
    render(<Harness plan={PLAN} services={services} />);
    expect(within(grid()).getByRole('columnheader', { name: 'People' })).not.toHaveTextContent('View only');
  });

  it('gives viewers plain names, with the label, and nothing to open', () => {
    render(<Harness plan={fixturePlan({ canEdit: false })} initial={{}} services={services} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    const table = screen.getByRole('table', { name: 'Runsheet table' });
    expect(within(table).getByRole('columnheader', { name: /People/ })).toHaveTextContent('View only');
    const people = table.querySelector('td.v3-bk-ppl') as HTMLElement;
    expect(people).toHaveTextContent('Mara Santos');
    fireEvent.click(people);
    key(people, 'F2');
    expect(screen.queryByRole('dialog', { name: /^People, / })).toBeNull();
  });

  it('removes the same word from the picker for a view-only plan with no search: chips can still be switched', () => {
    render(<Harness plan={PLAN} />);
    open(huddle());
    expect(within(picker()).queryByRole('button', { name: 'Add person' })).toBeNull();
    expect(within(picker()).getByRole('button', { name: 'Mara Santos is a guest' })).toBeInTheDocument();
  });
});
