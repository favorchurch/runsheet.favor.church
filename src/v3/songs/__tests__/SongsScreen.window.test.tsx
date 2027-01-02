/**
 * @jest-environment jsdom
 *
 * The open song and its form as a window over the list from 900, and the folded header row (issue 669).
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { fixtureEditing, fixtureHistory, fixtureLibrary, fixtureSong, fixtureUsage, fixtureWords, FIXTURE_NOW } from '../fixtures/data';
import { stepped } from '../fixtures/steps';
import { windowOfWidth } from '../fixtures/width';
import { SongsScreen, type SongsLoaders } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const before = '/songs?from=elsewhere';
function mount(search = '', { online = true, canEdit = true, state = {} } = {}) {
  window.history.pushState({}, '', before);
  window.history.pushState(state, '', '/songs' + search);
  const loaders: SongsLoaders = {
    library: async () => ({ ok: true, canEdit, songs: fixtureLibrary(canEdit) }),
    words: async () => ({ ok: true, words: fixtureWords() }),
    usage: async () => ({ ok: true, usage: fixtureUsage() }),
    song: async (id) => ({ ok: true, canEdit, song: fixtureSong(id, canEdit)! }),
    history: async (id) => ({ ok: true, history: fixtureHistory(id)! }),
    editing: fixtureEditing(),
  };
  return render(
    <StrictMode>
      <div className="v3">
        <SongsScreen loaders={loaders} now={FIXTURE_NOW} online={online} />
      </div>
    </StrictMode>,
  );
}

const address = () => window.location.pathname + window.location.search;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const listed = () => waitFor(() => expect(document.querySelector('.sg-t')).not.toBeNull());
const songWindow = (name = 'Anchor Deep') => screen.findByRole('dialog', { name });
const question = () => screen.queryByRole('dialog', { name: 'Leave without saving?' });

const WAYS: Array<[string, () => void]> = [
  ['Escape', () => void fireEvent.keyDown(document, { key: 'Escape' })],
  ['a click outside', () => void fireEvent.click(document.querySelector('.v3-scrim')!)],
  ['Close', () => void fireEvent.click(button('Close'))],
  ['Back', () => window.history.back()],
];

let resize: (width: number) => void;
beforeEach(() => {
  resize = windowOfWidth(1440);
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('the window', () => {
  it.each(WAYS)('%s closes a song opened from the list, in one step, with the focus on its row', async (_way, close) => {
    mount('?key=D');
    await listed();
    const steps = window.history.length;
    fireEvent.click(button('Anchor Deep'));
    expect(await songWindow()).toHaveAttribute('aria-modal', 'true');
    // The part that library.css makes green.
    expect(document.querySelector('.sg-pane .v3-sheet-h')).toContainElement(button('Close'));
    expect(window.history.length).toBe(steps + 1);
    await stepped(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address()).toBe('/songs?key=D');
    expect(button('Anchor Deep')).toHaveFocus();
    // No dead step: the next Back leaves the list.
    await stepped(() => window.history.back());
    expect(address()).toBe(before);
  });

  it.each(WAYS)('%s closes a song opened by its link, and the next Back leaves', async (_way, close) => {
    const router = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['songs'] };
    mount('?key=D&song=1002', { state: router });
    expect(await songWindow()).toContainElement(document.activeElement as HTMLElement);
    await stepped(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address()).toBe('/songs?key=D');
    expect(button('Anchor Deep')).toHaveFocus();
    // Without the app router's marks it would load the whole page again here.
    expect(window.history.state).toMatchObject(router);
    await stepped(() => window.history.back());
    expect(address()).toBe(before);
  });

  it.each(['list', 'form'])('leaves no dead step after the app router dropped the marks of the entry, over a %s', async (over) => {
    /** As its HistoryUpdater writes the entry after a refresh: its own marks and nothing else but the step. */
    const refresh = () => window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [] }, '', address());
    mount();
    await listed();
    fireEvent.click(button('Anchor Deep'));
    await songWindow();
    act(refresh);
    if (over === 'form') {
      fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
      await screen.findByLabelText('Artist');
      act(refresh);
      await stepped(() => void fireEvent.click(button('Close')));
      expect(address()).toBe('/songs?song=1002');
      act(refresh);
    }
    await stepped(() => void fireEvent.click(button('Close')));
    expect(address()).toBe('/songs');
    await stepped(() => window.history.back());
    expect(address()).toBe(before);
  });

  it('stays open when the press that opened it was the first of a double click', async () => {
    mount();
    await listed();
    fireEvent.click(button('Anchor Deep'), { detail: 1 });
    await songWindow();
    await stepped(() => void fireEvent.click(document.querySelector('.v3-scrim')!, { detail: 2 }));
    expect(await songWindow()).toBeInTheDocument();
  });

  it('stays closed when the second press of the double click that closed it lands on a row', async () => {
    mount();
    await listed();
    fireEvent.click(button('Anchor Deep'), { detail: 1 });
    await songWindow();
    await stepped(() => void fireEvent.click(document.querySelector('.v3-scrim')!, { detail: 1 }));
    const title = button('Anchor Deep');
    fireEvent.click(title, { detail: 2 });
    fireEvent.click(title.closest('tr')!, { detail: 2 });
    expect(address()).toBe('/songs');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Tab inside', async () => {
    mount('?song=1002&edit=1');
    fireEvent.change(await screen.findByLabelText('Artist'), { target: { value: 'Someone' } });
    const [first, last] = [button('Close'), button('Save')];
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it.each([
    ['page to window and back', [430, 932, 430]],
    ['window to page and back', [932, 430, 932]],
  ])('keeps the frame of a playing video, and the order of each width, from %s', async (_name, widths) => {
    resize(widths[0]);
    mount('?song=1001');
    const frame = await screen.findByTitle('All My Days on YouTube');
    // A frame that leaves the page, or is put in again at another place, loads again.
    const parents: Node[] = [];
    for (let node = frame.parentNode; node; node = node.parentNode) parents.push(node);
    const moved: Node[] = [];
    const watch = new MutationObserver((records) => {
      for (const { addedNodes, removedNodes } of records) moved.push(...Array.from(addedNodes), ...Array.from(removedNodes));
    });
    watch.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(document.querySelector('.sg-sung-b')!);
    const inWindow = ['.sg-lyrics', '.sg-files', '.song-video', '.sg-sung-b'];
    const onPage = ['.sg-files', '.sg-sung-b', '.sg-lyrics', '.song-video'];
    for (const width of widths) {
      await act(async () => resize(width));
      expect(screen.getByRole(width >= 900 ? 'dialog' : 'complementary', { name: 'All My Days' })).toBeInTheDocument();
      const parts = (width >= 900 ? inWindow : onPage).map((part) => document.querySelector('.sg-pane ' + part)!);
      parts.slice(1).forEach((part, index) => expect(parts[index].compareDocumentPosition(part)).toBe(Node.DOCUMENT_POSITION_FOLLOWING));
      expect(screen.getByTitle('All My Days on YouTube')).toBe(frame);
      expect(document.querySelector('.sg-sung-b')).toHaveAttribute('aria-expanded', 'true');
    }
    moved.push(...watch.takeRecords().flatMap(({ addedNodes, removedNodes }) => [...Array.from(addedNodes), ...Array.from(removedNodes)]));
    watch.disconnect();
    expect(moved.length).toBeGreaterThan(0);
    for (const node of [frame, ...parents]) expect(moved).not.toContain(node);
  });

  it('puts the list back at its place when a page is made wide enough to be a window over it', async () => {
    resize(820);
    mount();
    await listed();
    const page = { scrollY: 500, scrollHeight: 5000 };
    Object.defineProperty(window, 'scrollY', { configurable: true, value: page.scrollY });
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: page.scrollHeight });
    try {
      fireEvent.click(button('Anchor Deep'));
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
      act(() => resize(1440));
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 500);
      // And a window made a page gives the place back once it closes.
      act(() => resize(820));
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
      await stepped(() => void fireEvent.click(button('Back to Songs')));
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 500);
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
      Reflect.deleteProperty(document.documentElement, 'scrollHeight');
    }
  });

  it('gives the focus to New song when the saved song is not in the filtered list', async () => {
    mount('?key=D');
    await listed();
    fireEvent.click(button('New song'));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Brand New Song' } });
    await stepped(() => void fireEvent.click(button('Save')));
    await songWindow('Brand New Song');
    await stepped(() => void fireEvent.click(button('Close')));
    expect(button('New song')).toHaveFocus();
  });

  it('takes two quick presses for one', async () => {
    mount();
    await listed();
    fireEvent.click(button('Anchor Deep'));
    await songWindow();
    const back = jest.spyOn(window.history, 'back');
    await stepped(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(back).toHaveBeenCalledTimes(1);
    expect(address()).toBe('/songs');
  });

  it.each(WAYS)('%s asks first when something was typed, and Keep editing keeps all of it', async (_way, close) => {
    mount('?key=D');
    await listed();
    fireEvent.click(button('Anchor Deep'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const artist = await screen.findByLabelText('Artist');
    fireEvent.change(artist, { target: { value: 'Someone' } });
    await stepped(close);
    expect(question()).not.toBeNull();
    // Escape on the question closes only the question.
    await stepped(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(question()).toBeNull();
    expect(screen.getByLabelText('Artist')).toBe(artist);
    expect(artist).toHaveValue('Someone');
    expect(new URLSearchParams(window.location.search).get('edit')).toBe('1');
    await stepped(close);
    await stepped(() => void fireEvent.click(button('Discard')));
    expect(within(await songWindow()).getByRole('button', { name: 'Edit' })).toHaveFocus();
    expect(address()).toBe('/songs?key=D&song=1002');
  });

  it('a form opened by its link goes back to the list', async () => {
    mount('?song=1002&edit=1');
    await screen.findByLabelText('Artist');
    await stepped(() => window.history.back());
    expect(address()).toBe('/songs');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('New song takes the focus in Title and gives it back', async () => {
    mount();
    await listed();
    fireEvent.click(button('New song'));
    expect(within(await songWindow('New song')).getByLabelText('Title')).toHaveFocus();
    await stepped(() => void fireEvent.click(button('Close')));
    expect(button('New song')).toHaveFocus();
  });

  it('Escape in a menu on top closes only the menu', async () => {
    mount('?song=1002&edit=1');
    await screen.findByLabelText('Artist');
    fireEvent.click(button('More for Chorus'));
    await stepped(() => void fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(await songWindow('Edit song')).toBeInTheDocument();
  });

  it('keeps what was typed, its field and the focus over a resize past 900, both ways', async () => {
    mount('?song=1002&edit=1');
    const artist = await screen.findByLabelText('Artist');
    artist.focus();
    fireEvent.change(artist, { target: { value: 'Someone' } });
    for (const [width, role] of [[899, 'complementary'], [900, 'dialog']] as const) {
      act(() => resize(width));
      expect(screen.getByRole(role, { name: 'Edit song' })).toContainElement(artist);
      expect(artist).toHaveValue('Someone');
      expect(artist).toHaveFocus();
    }
  });
});

describe('under 900', () => {
  it('is a page with no scrim, and its link gets no extra step', async () => {
    resize(820);
    mount('?song=1002');
    const page = await screen.findByRole('complementary', { name: 'Anchor Deep' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.v3-scrim')).toBeNull();
    expect(page).toHaveClass('sg-pane', { exact: true });
    await stepped(() => window.history.back());
    expect(address()).toBe(before);
  });
});

describe('the header row', () => {
  const box = () => screen.queryByRole('group', { name: 'Show only' });
  const pick = (chip: RegExp, option: RegExp) => {
    fireEvent.click(button(chip));
    const menu = screen.getByRole('menu');
    // A press in a menu, which is drawn outside the box, leaves the box open.
    fireEvent.mouseDown(menu);
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: option }));
  };

  it('counts the filters that are on, without Sort or Find, and clears them', async () => {
    mount('?sort=last&find=a');
    await listed();
    fireEvent.click(button('Filters'));
    pick(/^Key$/, /^D/);
    pick(/^Tempo$/, /^No BPM/);
    fireEvent.click(button('Archived'));
    expect(button('Filters, 3 on')).toHaveTextContent('3');
    expect(box()).not.toBeNull();
    fireEvent.click(within(box()!).getByRole('button', { name: 'Clear filter' }));
    expect(address()).toBe('/songs?sort=last');
    expect(box()).toBeNull();
    expect(button('Filters')).toHaveFocus();
  });

  it('closes its box on Escape and on a press elsewhere, and a menu in it on its own', async () => {
    mount();
    await listed();
    fireEvent.click(button('Filters'));
    fireEvent.click(button('Key'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(box()).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(box()).toBeNull();
    expect(button('Filters')).toHaveFocus();
    fireEvent.click(button('Filters'));
    fireEvent.mouseDown(document.body);
    expect(box()).toBeNull();
  });

  it('stays open when a press gives the focus to the page around it, as Safari does, and a second menu works', async () => {
    mount();
    await listed();
    const page = document.querySelector<HTMLElement>('.v3')!;
    page.tabIndex = -1;
    /** Safari: the pressed button gets no focus, the nearest parent that can have it does. */
    const press = (name: string | RegExp) => {
      fireEvent.mouseDown(button(name));
      act(() => page.focus());
      expect(page).toHaveFocus();
      fireEvent.click(button(name));
    };
    press('Filters');
    press('Key');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^D/ }));
    expect(button(/^Key: /)).toHaveFocus();
    press('Tempo');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^No BPM/ }));
    expect(new URLSearchParams(window.location.search).get('tempo')).not.toBeNull();
    // Its own button closes it, and does not open it again.
    expect(box()).not.toBeNull();
    press(/^Filters/);
    expect(box()).toBeNull();
  });

  it('closes its box when the focus goes on to a control outside it', async () => {
    mount();
    await listed();
    fireEvent.click(button('Filters'));
    act(() => button('Key').focus());
    act(() => button('Tempo').focus());
    expect(box()).not.toBeNull();
    act(() => button('New song').focus());
    expect(box()).toBeNull();
    // Also from the page around it, where Safari puts the focus of a press.
    const page = document.querySelector<HTMLElement>('.v3')!;
    page.tabIndex = -1;
    fireEvent.click(button('Filters'));
    act(() => page.focus());
    expect(box()).not.toBeNull();
    act(() => button('New song').focus());
    expect(box()).toBeNull();
  });

  it('opens Find over the row and closes it, and its icon says what is still searched', async () => {
    mount();
    await listed();
    fireEvent.click(button('Find'));
    const field = screen.getByRole('searchbox', { name: 'Find songs' });
    expect(field).toHaveFocus();
    expect(screen.getByRole('search')).toHaveAttribute('data-open', 'true');
    fireEvent.change(field, { target: { value: 'anchor' } });
    fireEvent.click(button('Close Find'));
    expect(screen.getByRole('search')).not.toHaveAttribute('data-open');
    expect(button('Find: anchor')).toHaveFocus();
    fireEvent.click(button('Find: anchor'));
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue('');
    expect(screen.getByRole('search')).toHaveAttribute('data-open', 'true');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(button('Find')).toHaveFocus();
  });

  it('puts the list at its first row for another filter, and not when a song opens', async () => {
    mount();
    await listed();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });
    try {
      fireEvent.click(button('Anchor Deep'));
      await songWindow();
      await stepped(() => void fireEvent.click(button('Close')));
      expect(window.scrollTo).not.toHaveBeenCalled();
      fireEvent.click(button('Filters'));
      pick(/^Key$/, /^D/);
      expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    }
  });

  it('gives New song to editors only, and off without a connection', async () => {
    mount('', { canEdit: false });
    await listed();
    expect(screen.queryByRole('button', { name: 'New song' })).toBeNull();
    cleanup();
    mount('', { online: false });
    await listed();
    expect(button('New song')).toBeDisabled();
    expect(button('New song')).toHaveAccessibleDescription('Songs need a connection.');
  });
});
