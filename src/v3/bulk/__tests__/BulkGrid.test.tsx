/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import { DURATION_HINT } from '../cells';
import { DURING, Harness, MANILA, UPCOMING, barText, clearMedia, draftSend, mockMedia, notStored, ok, pressSave, saveBar, sentCells } from '../__fixtures__/harness';

const FIXTURE = fixturePlan({ canEdit: true });
/** A reload from Rock: an activity added at the top, or one removed. */
const withNewFirst = () => ({ ...FIXTURE, activities: [{ ...FIXTURE.activities[0], id: 99, titleText: 'Prayer', title: 'Prayer' }, ...FIXTURE.activities] });
const without = (id: number) => ({ ...FIXTURE, activities: FIXTURE.activities.filter((a) => a.id !== id) });
import { gridColumns } from '../BulkGrid';

// A loaded runner can take past the 1 s default for debounced saves and searches (250 ms) to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const grid = () => screen.getByRole('table', { name: 'Table grid' });
const frame = () => document.querySelector('.v3-bk') as HTMLElement;
const wrap = () => screen.getByRole('region', { name: /^Table view\./ });
const headers = () => within(grid()).getAllByRole('columnheader');
const header = (name: string) => headers().find((h) => h.getAttribute('data-key') === name)!;
const minutes = (title: string) => within(grid()).getByRole('textbox', { name: `Duration, ${title}` });
const title = (row: number) => within(grid()).getByRole('textbox', { name: `Activity title, row ${row}` });
const bodyRows = () => within(grid()).getAllByRole('row').slice(1).filter((tr) => !tr.classList.contains('v3-bk-now'));
/** Issue 322: the start time sits inside the Activity cell (the row header), above the title. */
const startOf = (rowIndex: number) => bodyRows()[rowIndex].querySelector('th .tc-act-time') as HTMLElement;
const formatBar = () => screen.queryByRole('toolbar', { name: 'Formatting' });
/** The cell a box lives in: a selected cell holds focus, an open one holds it in its box. */
const cellOf = (box: HTMLElement) => box.closest('td, th') as HTMLElement;
/** Selects a cell, then opens it with F2, as a person at a keyboard does. */
function openCell(box: HTMLElement) {
  const cell = cellOf(box);
  act(() => cell.focus());
  fireEvent.keyDown(cell, { key: 'F2' });
  return cell;
}

let scrollTo: jest.Mock;
beforeEach(() => {
  scrollTo = jest.fn(function (this: HTMLElement, options: ScrollToOptions) {
    if (options.left !== undefined) this.scrollLeft = options.left;
  });
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = scrollTo;
  // Leaving Bulk edit returns the page to where the timeline was read; jsdom does not scroll.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
});

describe('gridColumns', () => {
  it('puts the activity, minutes, detail and then each team note in Tab order', () => {
    expect(gridColumns(fixturePlan({ canEdit: true })).map((c) => c.label)).toEqual([
      'Activity',
      'Duration',
      'Detail',
      'Main instrument',
      'LED / Live screens',
      'Overlay / Broadcast',
      'Lighting',
      'Audio',
    ]);
  });
});

describe('C7 grid frame', () => {
  it('shows all 9 columns in order on every width, with the stated width per column', () => {
    for (const touch of [true, false]) {
      mockMedia({ touch });
      const { unmount } = render(<Harness />);
      expect(headers().map((h) => h.textContent)).toEqual([
        'Activity',
        'Duration',
        'People',
        'Detail',
        'Main instrument',
        'LED / Live screens',
        'Overlay / Broadcast',
        'Lighting',
        'Audio',
      ]);
      expect([...grid().querySelectorAll('col')].map((c) => c.className)).toEqual(
        ['act', 'min', 'ppl', 'detail', 'band', 'screens', 'broadcast', 'lighting', 'audio'].map((w) => `v3-bk-c-${w}`),
      );
      expect(wrap()).toHaveAccessibleName('Table view. 13 activities, 9 columns. Scrolls sideways.');
      unmount();
    }
  });

  it('keeps the headers and Activity sticky, and the whole plan in one row per activity', () => {
    render(<Harness />);
    expect(headers()[0]).toHaveClass('v3-bk-sticky');
    expect(within(grid()).getAllByRole('rowheader')[0]).toHaveClass('v3-bk-sticky');
    expect(bodyRows()).toHaveLength(13);
    expect(startOf(0)).toHaveTextContent('8:00 AM');
    expect(startOf(0)).toHaveAttribute('data-start', String(FIXTURE.activities[0].id));
    // The start time comes before the title inside the Activity cell.
    expect(startOf(0).compareDocumentPosition(title(1)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('13 activities · Planned end 10:46 AM')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
  });

  it('shades Activity once scrolled, moves the position bar, and drops Show more columns at the last column', () => {
    render(<Harness />);
    const region = wrap();
    Object.defineProperty(region, 'scrollWidth', { configurable: true, value: 2000 });
    Object.defineProperty(region, 'clientWidth', { configurable: true, value: 400 });
    region.scrollLeft = 0;
    fireEvent.scroll(region);
    expect(frame()).not.toHaveAttribute('data-scrolled');
    expect(frame()).not.toHaveAttribute('data-end');
    expect((document.querySelector('.v3-bk-pos i') as HTMLElement).style.width).toBe('20%');
    region.scrollLeft = 1600;
    fireEvent.scroll(region);
    expect(frame()).toHaveAttribute('data-scrolled');
    expect(frame()).toHaveAttribute('data-end');
    expect((document.querySelector('.v3-bk-pos i') as HTMLElement).style.left).toBe('80%');
  });

  it('Show more columns scrolls about one screen right, smoothly unless motion is reduced (C13)', () => {
    mockMedia({ touch: true });
    const { unmount } = render(<Harness />);
    Object.defineProperty(wrap(), 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(header('ACTIVITYTITLE'), 'offsetWidth', { configurable: true, value: 144 });
    fireEvent.click(screen.getByRole('button', { name: 'Show more columns' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 197, behavior: 'smooth' });
    unmount();

    mockMedia({ touch: true, reduce: true });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Show more columns' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 160, behavior: 'auto' });
  });

  it('keeps the frame for pans only: no row action inside the grid but the drag grip (C13, issue 351 R1)', () => {
    render(<Harness />);
    // The pin in Activity's header is a control of the header row, not a row action (issue 351 C20).
    const buttons = within(grid()).queryAllByRole('button').filter((button) => !button.classList.contains('v3-bk-pin'));
    expect(buttons).toHaveLength(bodyRows().length);
    for (const button of buttons) expect(button).toHaveClass('v3-bk-grip');
    const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');
    expect(css).toMatch(/\.v3-bk-wrap \{[^}]*touch-action: pan-x pan-y;/);
    expect(css).toMatch(/\.v3-bk-wrap \{[^}]*overscroll-behavior: contain;/);
  });
});

describe('C8 cells', () => {
  it('selects a People cell like any other, says nothing about the timeline, and holds no box to type in', () => {
    render(<Harness />);
    const people = bodyRows()[0].querySelectorAll('td')[1];
    expect(people).toHaveClass('v3-bk-ppl');
    expect(people.querySelector('input, textarea, [contenteditable]')).toBeNull();
    fireEvent.click(people);
    expect(screen.queryByText('People are edited in the timeline.')).not.toBeInTheDocument();
    expect(people).toHaveAttribute('data-selected');
    expect(people).not.toHaveAttribute('data-editing');
  });

  it('shows the start time in the Activity cell, not editable, with no Start cell hint', () => {
    render(<Harness />);
    expect(startOf(0)).toHaveClass('tc-act-time');
    expect(startOf(0).tagName).toBe('SPAN');
    expect(startOf(0).closest('[contenteditable], input, textarea')).toBeNull();
    fireEvent.click(startOf(0));
    expect(screen.queryByText(/Start times follow the durations before them/)).not.toBeInTheDocument();
  });

  it('shows Duration as a number with a muted min unit', () => {
    render(<Harness />);
    const label = minutes('MC1').closest('.tc-dur')!;
    expect(label).toHaveClass('tc-dur');
    expect(label.querySelector('.tc-unit')).toHaveTextContent('min');
    expect(label.querySelector('.tc-unit')).toHaveAttribute('aria-hidden', 'true');
    expect(minutes('MC1')).toHaveValue('3');
  });

  it('takes "3:17" in the Duration cell and drops the min unit while it has seconds (issue 355)', () => {
    render(<Harness />);
    const label = minutes('MC1').closest('.tc-dur')!;
    fireEvent.change(minutes('MC1'), { target: { value: '3:17' } });
    expect(minutes('MC1')).toHaveValue('3:17');
    expect(minutes('MC1')).not.toHaveAttribute('aria-invalid');
    expect(label.querySelector('.tc-unit')).toBeNull();
    fireEvent.change(minutes('MC1'), { target: { value: '4' } });
    expect(label.querySelector('.tc-unit')).toHaveTextContent('min');
  });

  it("marks an open cell's column, so it can be placed after a sideways scroll, and no row", () => {
    render(<Harness />);
    openCell(minutes('MC1'));
    expect(header('DURATION')).toHaveClass('v3-bk-colf');
    expect(grid().querySelector('.v3-bk-rowf')).toBeNull();
    fireEvent.keyDown(minutes('MC1'), { key: 'Escape' });
    expect(header('DURATION')).not.toHaveClass('v3-bk-colf');
  });

  it('labels every editable cell with its column and activity', () => {
    render(<Harness />);
    expect(within(grid()).getByRole('textbox', { name: 'Lighting, Sermon' })).toBeInTheDocument();
    expect(within(grid()).getByRole('textbox', { name: 'Detail, MC1' })).toBeInTheDocument();
  });
});

describe('a reload while a cell is open', () => {
  const bar = () => screen.queryByRole('toolbar', { name: 'Cell navigation' });

  it('keeps the cell bar on the same activity when a row is added above', () => {
    mockMedia({ touch: true });
    const view = render(<Harness plan={FIXTURE} />);
    openCell(minutes('MC2'));
    expect(bar()).toHaveTextContent('MC2');
    view.rerender(<Harness plan={withNewFirst()} />);
    expect(minutes('MC2')).toHaveFocus();
    expect(bar()).toHaveTextContent('MC2');
    expect(bar()).not.toHaveTextContent('Slow Songs');
    fireEvent.click(screen.getByRole('button', { name: 'Same column, next activity' }));
    expect(minutes('Just A Minute')).toHaveFocus();
  });

  it('drops the cell bar and lets the tab bar back when the open row is removed', () => {
    mockMedia({ touch: true });
    const view = render(<Harness plan={FIXTURE} />);
    openCell(minutes('MC2'));
    expect(frame()).toHaveAttribute('data-kb');
    view.rerender(<Harness plan={without(9)} />);
    expect(bar()).toBeNull();
    expect(frame()).not.toHaveAttribute('data-kb');
  });

  it('shows no cell bar for a selected cell, only for an open one (A6)', () => {
    mockMedia({ touch: true });
    render(<Harness plan={FIXTURE} />);
    act(() => cellOf(minutes('MC2')).focus());
    expect(cellOf(minutes('MC2'))).toHaveAttribute('data-selected');
    expect(bar()).toBeNull();
    fireEvent.keyDown(cellOf(minutes('MC2')), { key: 'F2' });
    expect(bar()).toHaveTextContent('MC2');
  });

  it('closes an open text cell whose activity a reload removed, instead of opening another activity', async () => {
    const view = render(<Harness plan={FIXTURE} />);
    openCell(within(grid()).getByRole('textbox', { name: 'Detail, MC2' }));
    await waitFor(() => expect(within(grid()).getByRole('textbox', { name: 'Detail, MC2' })).toHaveAttribute('contenteditable', 'true'));
    view.rerender(<Harness plan={withNewFirst()} />);
    expect(within(grid()).getByRole('textbox', { name: 'Detail, MC2' })).toHaveAttribute('contenteditable', 'true');
    expect(within(grid()).getByRole('textbox', { name: 'Detail, Slow Songs' })).not.toHaveAttribute('contenteditable');
    view.rerender(<Harness plan={without(9)} />);
    expect(grid().querySelector('[contenteditable="true"]')).toBeNull();
    expect(grid().querySelector('[data-selected]')).toBeNull();
  });
});

describe('shared formatting tools (issues 322 and 351)', () => {
  it('are not there until a rich cell is open, then format that cell from the workspace bar', async () => {
    render(<Harness />);
    expect(formatBar()).toBeNull();

    openCell(within(grid()).getByRole('textbox', { name: 'Detail, MC2' }));
    await waitFor(() => expect(within(grid()).getByRole('textbox', { name: 'Detail, MC2' })).toHaveAttribute('contenteditable', 'true'));
    await waitFor(() => expect(formatBar()).toHaveTextContent('Formatting Detail in MC2'));
    for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Text colour', 'Highlight', 'Bulleted list', 'Numbered list', 'Align left', 'Align centre', 'Align right', 'Clear formatting']) {
      expect(within(formatBar()!).getByRole('button', { name })).toHaveAttribute('aria-disabled', 'false');
    }
    // The tools are in the header's workspace bar, never in the table. The header is inside the frame (issue 520).
    expect(formatBar()!.closest('.v3-ws-top .v3-wsbar')).not.toBeNull();
    expect(frame().querySelector('.v3-bk-lead-head')!.contains(formatBar())).toBe(true);
    expect(grid().contains(formatBar())).toBe(false);
    expect(within(grid()).queryByRole('toolbar')).toBeNull();
  });

  it('opens the Text colour picker as a radio group starting at Default colour', async () => {
    render(<Harness />);
    openCell(within(grid()).getByRole('textbox', { name: 'Detail, MC2' }));
    await waitFor(() => expect(within(formatBar()!).getByRole('button', { name: 'Text colour' })).toHaveAttribute('aria-disabled', 'false'));
    fireEvent.click(within(formatBar()!).getByRole('button', { name: 'Text colour' }));
    const dialog = await screen.findByRole('dialog', { name: 'Text colour' });
    const radios = within(within(dialog).getByRole('radiogroup')).getAllByRole('radio');
    expect(radios[0]).toHaveAccessibleName('Default colour');
    expect(within(formatBar()!).getByRole('button', { name: 'Text colour' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('is absent for view-only people on the read-only table', () => {
    render(<Harness plan={fixturePlan({ canEdit: false })} initial={{}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    expect(screen.getByRole('table', { name: 'Runsheet table' })).toBeInTheDocument();
    expect(formatBar()).toBeNull();
  });
});

describe('C10 saving', () => {
  const chip = () => document.querySelector('.v3-svc-tools .v3-sync');
  const cellFor = (name: string) => minutes(name).closest('td')!;

  it('marks a changed cell and says it is not saved, never Saved, and nothing is sent', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    render(<Harness save={save} send={send} />);
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    expect(cellFor('Doors Open')).toHaveClass('v3-dm-changed');
    expect(cellFor('Doors Open')).toHaveTextContent('Changed');
    expect(barText()).toBe('1 change not saved');
    expect(chip()).toHaveTextContent('1 not saved');
    expect(chip()).not.toHaveTextContent('Saved');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('tints a cell that Save did not store, says so, and offers Try again', async () => {
    render(<Harness send={notStored()} />);
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    await pressSave();
    expect(cellFor('Doors Open')).toHaveClass('v3-dm-bad');
    expect(cellFor('Doors Open')).toHaveTextContent('Not saved');
    expect(cellFor('Pre-roll Starts')).not.toHaveClass('v3-dm-bad');
    expect(within(saveBar()).getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('keeps a cleared minutes cell as it is until it is fixed, and Save goes to it and sends nothing', async () => {
    const send = draftSend();
    render(<Harness send={send} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    fireEvent.change(minutes('Sermon'), { target: { value: '' } });
    fireEvent.blur(minutes('Sermon'));
    expect(minutes('Sermon')).toHaveValue('');
    await pressSave();
    expect(send).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(DURATION_HINT);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: 11, field: 'DURATION', value: '47' })]);
  });

  it('asks before Cards while a cell is not saved, and sends nothing', () => {
    const save = jest.fn(ok);
    const send = draftSend();
    render(<Harness save={save} send={send} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(screen.getByRole('dialog', { name: 'Save 1 change?' })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('clears the mark only once the Save is answered', async () => {
    let answer: () => void = () => undefined;
    const send = jest.fn((input: SaveDraftInput) => new Promise<SaveDraftResult>((done) => (answer = () => done(stored(input)))));
    render(<Harness send={send} />);
    fireEvent.change(minutes('Doors Open'), { target: { value: '30' } });
    await pressSave();
    expect(barText()).toBe('Saving 1 change');
    expect(cellFor('Doors Open')).toHaveClass('v3-dm-changed');
    await act(async () => answer());
    await waitFor(() => expect(cellFor('Doors Open')).not.toHaveClass('v3-dm-changed'));
    expect(barText()).toBe('Saved');
  });

  it('asks which title stays when someone else saved it too, and sends over theirs only on that pick', async () => {
    const send = draftSend();
    send.mockImplementationOnce(async () => ({
      status: 'review',
      items: [],
      conflicts: [
        {
          target: { kind: 'field', itemId: 11, field: 'ACTIVITYTITLE' },
          itemId: 11,
          kind: 'value',
          field: 'ACTIVITYTITLE',
          yours: 'Sermon part 3',
          theirs: 'Message',
          by: { personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:00:00.000Z' },
        },
      ],
      newIds: {},
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    }));
    render(<Harness send={send} />);
    fireEvent.change(title(11), { target: { value: 'Sermon part 3' } });
    await pressSave();
    const review = screen.getByRole('dialog', { name: '1 change to review' });
    expect(send).toHaveBeenCalledTimes(1);
    fireEvent.click(within(review).getAllByRole('radio')[0]);
    await act(async () => {
      fireEvent.click(within(review).getByRole('button', { name: 'Save 1 change' }));
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].fields).toEqual([expect.objectContaining({ itemId: 11, field: 'ACTIVITYTITLE', baseValue: 'Message', value: 'Sermon part 3' })]);
  });
});

describe('C11 team view in Bulk edit', () => {
  const choose = (team: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^View: / }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: team }));
  };

  it("emphasises the team's column, quiets the other team columns, hides none and keeps them editable", () => {
    render(<Harness />);
    choose('Audio');
    expect(header('AUDIO')).toHaveClass('v3-bk-hit');
    expect(header('AUDIO')).toHaveTextContent('Audio, selected team');
    for (const key of ['MAININSTRUMENT', 'LED WALL', 'OVERLAYBROADCAST', 'LIGHTING', 'PEOPLE']) expect(header(key)).toHaveClass('v3-bk-dim');
    for (const key of ['ACTIVITYTITLE', 'DURATION', 'DESCRIPTION']) {
      expect(header(key)).not.toHaveClass('v3-bk-dim');
      expect(header(key)).not.toHaveClass('v3-bk-hit');
    }
    expect(headers()).toHaveLength(9);
    expect(header('START')).toBeUndefined();
    expect(within(grid()).getByRole('textbox', { name: 'Lighting, Sermon' }).closest('td')).toHaveClass('v3-bk-dim');
    choose('All');
    expect(grid().querySelectorAll('.v3-bk-hit, .v3-bk-dim')).toHaveLength(0);
  });

  it('Platform selects People', () => {
    render(<Harness />);
    choose('Platform');
    expect(header('PEOPLE')).toHaveClass('v3-bk-hit');
    expect(header('AUDIO')).toHaveClass('v3-bk-dim');
  });

  it('brings the chosen column next to Activity: at once on entry, smoothly when chosen here', () => {
    Object.defineProperty(HTMLTableCellElement.prototype, 'offsetLeft', {
      configurable: true,
      get(this: HTMLElement) {
        return { AUDIO: 1200, LIGHTING: 1016, ACTIVITYTITLE: 0 }[this.getAttribute('data-key') ?? ''] ?? 0;
      },
    });
    Object.defineProperty(HTMLTableCellElement.prototype, 'offsetWidth', { configurable: true, get: () => 144 });
    try {
      render(<Harness view="audio" />);
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 1056, behavior: 'auto' });
      choose('Lighting');
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 872, behavior: 'smooth' });
    } finally {
      delete (HTMLTableCellElement.prototype as { offsetLeft?: unknown }).offsetLeft;
      delete (HTMLTableCellElement.prototype as { offsetWidth?: unknown }).offsetWidth;
    }
  });

  it('keeps one selection across Timeline and Bulk edit', () => {
    render(<Harness />);
    choose('Lighting');
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(screen.getByRole('button', { name: 'View: Lighting' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(header('LIGHTING')).toHaveClass('v3-bk-hit');
  });
});

describe('C12 running service', () => {
  it('puts the thin campus time row in the grid and leaves the rows above editable and not muted', () => {
    render(<Harness schedule={MANILA} editing />);
    const now = grid().querySelector('tr.v3-bk-now')!;
    expect(now).toHaveTextContent('9:47 AM Manila time. Rows above were planned for earlier.');
    // The time row sits before Sermon (9:44 to 10:29), after Just A Minute.
    expect(now.nextElementSibling).toContainElement(title(11));
    expect(now.previousElementSibling).toContainElement(title(10));
    expect(title(1)).not.toBeDisabled();
    expect(title(1).closest('tr')!.querySelectorAll('.v3-muted, .v3-bk-dim')).toHaveLength(0);
    fireEvent.change(title(1), { target: { value: 'Huddle' } });
    expect(title(1)).toHaveValue('Huddle');
  });

  it('puts the time row after the last row once every row is past', () => {
    // Shortened here while the service runs (the plan Rock holds still ends at 10:46 AM).
    render(<Harness schedule={MANILA} editing />);
    for (const id of [11, 12, 13]) fireEvent.change(minutes(FIXTURE.activities.find((a) => a.id === id)!.titleText), { target: { value: '1' } });
    const now = grid().querySelector('tr.v3-bk-now')!;
    expect(now.previousElementSibling).toContainElement(title(13));
    expect(now.nextElementSibling).toBeNull();
  });

  it('puts the time row before the first row of a running service while no row is past yet', () => {
    // 8:05 AM: the service started at 8:00 AM and Runsheet Huddle runs until 8:10 AM.
    render(<Harness schedule={MANILA} editing clock={{ ...DURING, minutes: 8 * 60 + 5 }} />);
    const now = grid().querySelector('tr.v3-bk-now')!;
    expect(now).toHaveTextContent(/^8:05 AM Manila time\.$/);
    expect(now.previousElementSibling).toBeNull();
    expect(now.nextElementSibling).toContainElement(title(1));
    expect(grid().querySelectorAll('tr.v3-bk-now')).toHaveLength(1);
  });

  it('shows no time row on the service day before the service starts or after it ends', () => {
    for (const minutes of [7 * 60 + 59, 11 * 60]) {
      const { unmount } = render(<Harness schedule={MANILA} editing clock={{ ...DURING, minutes }} />);
      expect(grid().querySelector('tr.v3-bk-now')).toBeNull();
      unmount();
    }
  });

  it('shows no time row on an upcoming service', () => {
    render(<Harness schedule={UPCOMING} />);
    expect(grid().querySelector('tr.v3-bk-now')).toBeNull();
  });
});

describe('bulk edit on every width', () => {
  it('is offered under 900 and on touch screens, as at 900 and up', () => {
    for (const touch of [true, false]) {
      mockMedia({ touch });
      const { unmount } = render(<Harness initial={{ layout: 'timeline' }} />);
      fireEvent.click(screen.getByRole('button', { name: 'Table' }));
      expect(grid()).toBeInTheDocument();
      unmount();
    }
  });

  it('keeps unsaved work when a switch to Cards is turned down', () => {
    const send = draftSend();
    render(<Harness send={send} />);
    fireEvent.change(title(11), { target: { value: 'Message' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(title(11)).toHaveValue('Message');
    expect(barText()).toBe('1 change not saved');
    expect(send).not.toHaveBeenCalled();
  });

  it('shows the View button in Bulk edit too', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'View: All' })).toBeInTheDocument();
  });

  it('moves later starts at once, and stores the cell only at Save', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    render(<Harness save={save} send={send} />);
    fireEvent.change(minutes('Sermon'), { target: { value: '47' } });
    expect(startOf(11)).toHaveTextContent('10:31 AM');
    expect(screen.getByText('13 activities · Planned end 10:48 AM')).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: 11, field: 'DURATION', value: '47' })]);
    expect(save).not.toHaveBeenCalled();
  });

  it('moves the selection across with Tab, down with Enter, back with Shift+Tab, and opens a text cell for typing (A2)', async () => {
    render(<Harness />);
    act(() => cellOf(title(1)).focus());
    fireEvent.keyDown(cellOf(title(1)), { key: 'Tab' });
    expect(cellOf(minutes('Runsheet Huddle'))).toHaveFocus();
    fireEvent.keyDown(cellOf(minutes('Runsheet Huddle')), { key: 'Enter' });
    expect(cellOf(minutes('All-In Huddle'))).toHaveFocus();
    fireEvent.keyDown(cellOf(minutes('All-In Huddle')), { key: 'Tab', shiftKey: true });
    expect(cellOf(title(2))).toHaveFocus();
    fireEvent.keyDown(cellOf(title(2)), { key: 'Enter' });
    expect(cellOf(title(3))).toHaveFocus();
    // Tab goes on across People to Detail, which opens with F2.
    fireEvent.keyDown(cellOf(title(3)), { key: 'Tab' });
    fireEvent.keyDown(cellOf(minutes('All Teams Prep, Doors Open')), { key: 'Tab' });
    fireEvent.keyDown(cellOf(minutes('All Teams Prep, Doors Open')).nextElementSibling!, { key: 'Tab' });
    const detail = cellOf(within(grid()).getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }));
    expect(detail).toHaveFocus();
    fireEvent.keyDown(detail, { key: 'F2' });
    expect(await within(grid()).findByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' })).toHaveAttribute('contenteditable', 'true');
  });
});
