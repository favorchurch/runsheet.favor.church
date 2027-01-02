/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { LINK_PLACEHOLDER } from '../links/linkModel';
import { Harness, clearMedia, mockMedia } from '../__fixtures__/harness';
import { songKeyPlan } from '../__fixtures__/songKeyPlan';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/bulk/words/styles', () => ({}), { virtual: true });

const box = (top: number, left: number, width: number, height: number) => ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => '' }) as DOMRect;
/** The room of the table and the words in it, which jsdom does not lay out. */
let wordsAt = box(400, 300, 80, 18);
/** The height of the bar's second row when it shows. */
const MORE_ROW = 41;
/** Where the bar's buttons stand, for what hangs from them. */
let buttonAt = 500;
/** The height of an open swatch popover. */
let popHeight = 0;

beforeEach(() => {
  wordsAt = box(400, 300, 80, 18);
  buttonAt = 500;
  popHeight = 0;
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('v3-bk-wrap')) return box(0, 0, 1000, 700);
    if (this.classList.contains('v3-bk-link')) return box(wordsAt.bottom, 280, 200, 40);
    if (this.classList.contains('v3-bk-problem')) return box(wordsAt.bottom + 40, 280, 200, 20);
    if (this.classList.contains('v3-bk-foot')) return box(600, 0, 1000, 100);
    return this.closest('.v3-wb') ? box(buttonAt, 300, 32, 32) : box(0, 0, 0, 0);
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('v3-wb') ? 218 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('v3-wb-more')) return MORE_ROW;
      if (this.classList.contains('tc-pop')) return popHeight;
      return this.classList.contains('v3-wb') ? 42 + (this.querySelector('.v3-wb-more') ? MORE_ROW : 0) : 0;
    },
  });
  Range.prototype.getBoundingClientRect = () => wordsAt;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(async () => {
  // An open cell holds a history entry: unmounting goes back, and that must land before the next test opens a cell.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 50));
  clearMedia();
  for (const name of ['clientWidth', 'offsetWidth', 'offsetHeight']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
  delete (Range.prototype as unknown as Record<string, unknown>).getClientRects;
  jest.restoreAllMocks();
});

const bar = () => screen.queryByRole('toolbar', { name: 'Format the selected words' });
const withSong = () => songKeyPlan(fixturePlan({ canEdit: true }));
const names = (el: HTMLElement) => within(el).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
const tool = (name: string) => within(bar()!).getByRole('button', { name });
const cellAt = (name: string) => screen.getByRole('textbox', { name }).closest('td')!;
const cellOf = () => cellAt('Detail, All Teams Prep, Doors Open');
const words = (editor: Editor) => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);

/** Opens the Detail cell as a person does and answers with its editor, once the editor holds the focus. */
async function openCell() {
  const cell = cellOf();
  fireEvent.doubleClick(cell);
  await waitFor(() => expect(cell.querySelector('.ProseMirror')).toHaveFocus());
  return { cell, editor: (cell.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor };
}
const select = (editor: Editor, from: number, to: number) => act(() => void editor.commands.setTextSelection({ from, to }));
async function openWithWords() {
  const open = await openCell();
  await select(open.editor, 1, 6);
  await waitFor(() => expect(bar()).toBeInTheDocument());
  return open;
}
const key = (el: Element, name: string, more: Record<string, unknown> = {}) => act(async () => void fireEvent.keyDown(el, { key: name, ...more }));

describe('the small bar beside the selected words (issue 671)', () => {
  it('shows beside selected words with its first tools, 8px above them, and leaves with the selection', async () => {
    render(<Harness />);
    const { editor } = await openCell();
    expect(bar()).not.toBeInTheDocument();
    await select(editor, 1, 6);
    await waitFor(() => expect(bar()).toBeInTheDocument());
    expect(words(editor)).toBe('Final');
    expect(names(bar()!)).toEqual(['Bold', 'Text colour', 'Bulleted list', 'Numbered list', 'Attach link', 'More tools']);
    expect(bar()).toHaveStyle({ top: '350px', left: '231px' });
    await select(editor, 6, 6);
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it('shows the rest under More tools, in order', async () => {
    render(<Harness />);
    await openWithWords();
    fireEvent.click(tool('More tools'));
    expect(names(bar()!).slice(6)).toEqual(['Italic', 'Underline', 'Strikethrough', 'Highlight', 'Align left', 'Align centre', 'Align right', 'Clear formatting']);
    // Two rows are taller: the bar moves up to stay 8px above the words.
    expect(bar()).toHaveStyle({ top: '309px' });
    fireEvent.click(tool('Fewer tools'));
    expect(names(bar()!)).toHaveLength(6);
  });

  it('keeps the cell open and the words selected on a press, shares the header bar state, and joins the cell step in Undo', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    expect(fireEvent.mouseDown(tool('Bold'))).toBe(false);
    await act(async () => void fireEvent.click(tool('Bold')));
    fireEvent.click(tool('More tools'));
    await act(async () => void fireEvent.click(tool('Italic')));
    expect(words(editor)).toBe('Final');
    expect(editor.getHTML()).toContain('<strong><em>Final</em></strong>');
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(tool('Bold')).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('toolbar', { name: 'Formatting' })).getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    // Leaving the cell ends its step: one Undo of the runsheet takes back everything the bar did in that visit.
    await act(async () => void fireEvent.mouseDown(cellAt('Duration, Pre-roll Starts')));
    await act(async () => void fireEvent.click(cellAt('Duration, Pre-roll Starts')));
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).toBeNull());
    expect(cell.querySelector('strong em')).toHaveTextContent('Final');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Undo' })));
    await waitFor(() => expect(cell.querySelector('strong, em')).toBeNull());
    expect(cell).toHaveTextContent('Final checks. Hosts to stations.');
  });

  it('is reached with Alt+F10, walked with the arrows, Home and End, and left with Escape; a second Escape closes the cell', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    const text = editor.view.dom as HTMLElement;
    await key(text, 'F10', { altKey: true });
    expect(tool('Bold')).toHaveFocus();
    expect(bar()).toBeInTheDocument();
    await key(tool('Bold'), 'ArrowRight');
    expect(tool('Text colour')).toHaveFocus();
    await key(tool('Text colour'), 'End');
    expect(tool('More tools')).toHaveFocus();
    await key(tool('More tools'), 'ArrowRight');
    expect(tool('Bold')).toHaveFocus();
    await key(tool('Bold'), 'ArrowLeft');
    expect(tool('More tools')).toHaveFocus();
    await key(tool('More tools'), 'Home');
    expect(tool('Bold')).toHaveFocus();
    await key(tool('Bold'), 'Escape');
    expect(text).toHaveFocus();
    expect(words(editor)).toBe('Final');
    expect(bar()).toBeInTheDocument();
    await key(text, 'Escape');
    await waitFor(() => expect(cell.querySelector('.ProseMirror')).toBeNull());
    expect(bar()).not.toBeInTheDocument();
  });

  it('goes back to the words on Tab from the bar, the cell still open', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    await key(editor.view.dom, 'F10', { altKey: true });
    await key(tool('Bold'), 'Tab');
    expect(editor.view.dom).toHaveFocus();
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
  });

  it('goes back to the words on Tab from a swatch, not to the button the swatches hung from', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    await key(editor.view.dom, 'F10', { altKey: true });
    for (const shiftKey of [false, true]) {
      await act(async () => tool('Text colour').focus());
      await act(async () => void fireEvent.click(tool('Text colour')));
      const swatch = screen.getByRole('radio', { name: 'Default colour' });
      expect(swatch).toHaveFocus();
      await key(swatch, 'Tab', { shiftKey });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(editor.view.dom).toHaveFocus();
    }
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(words(editor)).toBe('Final');
  });

  it('moves with the selection when one selection changes into another', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    expect(bar()).toHaveStyle({ top: '350px', left: '231px' });
    wordsAt = box(300, 500, 80, 18);
    await select(editor, 7, 13);
    expect(words(editor)).toBe('checks');
    expect(bar()).toHaveStyle({ top: '250px', left: '431px' });
  });

  it('stays away while the key list of a song is open', async () => {
    render(<Harness plan={withSong()} />);
    await openWithWords();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Change key Bb/ })));
    const list = screen.getByRole('dialog', { name: 'Key for this service' });
    expect(list.contains(document.activeElement)).toBe(true);
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it('opens the cell link field from Attach link and stays beside the words', async () => {
    render(<Harness />);
    const { cell } = await openWithWords();
    await act(async () => void fireEvent.click(tool('Attach link')));
    const field = within(cell).getByPlaceholderText(LINK_PLACEHOLDER);
    expect(field).toHaveFocus();
    expect(tool('Attach link')).toHaveAttribute('aria-pressed', 'true');
  });

  it('gives the words the focus back as Attach link shuts the field, not a frame later', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    await act(async () => void fireEvent.click(tool('Attach link')));
    expect(within(cell).getByPlaceholderText(LINK_PLACEHOLDER)).toHaveFocus();
    fireEvent.click(tool('Attach link'));
    expect(editor.view.dom).toHaveFocus();
    expect(words(editor)).toBe('Final');
  });

  it('is hidden while the mouse still drags over the words', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    // ProseMirror asks what is under the pointer, which jsdom cannot say.
    (document as { elementFromPoint?: unknown }).elementFromPoint = () => null;
    fireEvent.mouseDown(editor.view.dom.querySelector('p')!, { button: 0 });
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
    fireEvent.mouseUp(document.body);
    await waitFor(() => expect(bar()).toBeInTheDocument());
    // A drag of the words and a menu opened mid-press end without a mouseup.
    for (const end of ['dragEnd', 'contextMenu'] as const) {
      fireEvent.mouseDown(editor.view.dom.querySelector('p')!, { button: 0 });
      await waitFor(() => expect(bar()).not.toBeInTheDocument());
      fireEvent[end](document.body);
      await waitFor(() => expect(bar()).toBeInTheDocument());
    }
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it('is hidden from sight when the words leave the room, and comes back with them', async () => {
    render(<Harness />);
    await openWithWords();
    const el = bar()!;
    wordsAt = box(900, 300, 80, 18);
    await act(async () => void fireEvent.scroll(document.querySelector('.v3-bk-wrap')!));
    expect(el).toHaveStyle({ visibility: 'hidden' });
    wordsAt = box(20, 300, 80, 18);
    await act(async () => void fireEvent.scroll(document.querySelector('.v3-bk-wrap')!));
    expect(el).not.toHaveStyle({ visibility: 'hidden' });
    expect(el).toHaveStyle({ top: '46px' });
  });

  const scroll = () => act(async () => void fireEvent.scroll(document.querySelector('.v3-bk-wrap')!));

  it('shuts the second row, and does not vanish, when only one row has room beside the words', async () => {
    render(<Harness />);
    await openWithWords();
    // 60px above the words and 60px below them.
    wordsAt = box(60, 300, 80, 580);
    await scroll();
    fireEvent.click(tool('More tools'));
    expect(bar()).toBeInTheDocument();
    expect(tool('More tools')).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives the focus back to the words when the bar leaves the room with the focus in it', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    await key(editor.view.dom, 'F10', { altKey: true });
    expect(tool('Bold')).toHaveFocus();
    wordsAt = box(900, 300, 80, 18);
    await scroll();
    expect(editor.view.dom).toHaveFocus();
  });

  it('keeps the focus on the button when the bar moves under open swatches', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    await key(editor.view.dom, 'F10', { altKey: true });
    await act(async () => tool('Text colour').focus());
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(screen.getByRole('radio', { name: 'Default colour' })).toHaveFocus();
    wordsAt = box(300, 300, 80, 18);
    await scroll();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tool('Text colour')).toHaveFocus();
  });

  /** As a browser does, and jsdom does not: what is hidden from sight cannot take the focus. */
  const hiddenTakesNoFocus = () => {
    const real = HTMLElement.prototype.focus;
    jest.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      if (!this.closest('[style*="visibility: hidden"]')) real.call(this, options);
    });
  };

  it('keeps the focus in the words under swatches a press opened, when the bar moves', async () => {
    hiddenTakesNoFocus();
    render(<Harness />);
    const { editor } = await openWithWords();
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(editor.view.dom).toHaveFocus();
    wordsAt = box(300, 300, 80, 18);
    await scroll();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(editor.view.dom).toHaveFocus();
  });

  it('shuts swatches a press opened on Escape, keeping the cell and what was typed', async () => {
    hiddenTakesNoFocus();
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    await act(async () => void fireEvent.click(tool('Bold')));
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toBeInTheDocument();
    await key(editor.view.dom, 'Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(cell.querySelector('strong')).toHaveTextContent('Final');
    expect(words(editor)).toBe('Final');
    expect(bar()).toBeInTheDocument();
  });

  it('is hidden when the words are behind the bar pinned over the bottom of the table', async () => {
    render(<Harness />);
    await openWithWords();
    // Where the header scrolls with the table, the bar under it is inside the table's frame, pinned to its bottom.
    const foot = Object.assign(document.createElement('div'), { className: 'v3-bk-foot' });
    foot.style.bottom = '0px';
    document.querySelector('.v3-bk-wrap')!.appendChild(foot);
    const el = bar()!;
    wordsAt = box(620, 300, 80, 18);
    await scroll();
    expect(el).toHaveStyle({ visibility: 'hidden' });
    wordsAt = box(400, 300, 80, 18);
    await scroll();
    expect(el).not.toHaveStyle({ visibility: 'hidden' });
  });

  it('gives the focus back to the words when the second row shuts from under it', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    fireEvent.click(tool('More tools'));
    await act(async () => tool('Italic').focus());
    // 60px above the words and 60px below them: one row fits, two do not.
    wordsAt = box(60, 300, 80, 580);
    await scroll();
    expect(editor.view.dom).toHaveFocus();
    expect(tool('More tools')).toHaveAttribute('aria-expanded', 'false');
  });

  it('leaves when the focus is dropped from the bar', async () => {
    render(<Harness />);
    const { editor } = await openWithWords();
    await key(editor.view.dom, 'F10', { altKey: true });
    // Past the read that the editor's own blur queued, so that only the drop itself is left to be noticed.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(bar()).toBeInTheDocument();
    // Focus dropped to nowhere. A browser names no element it goes to, where jsdom's blur() names the document.
    await act(async () => tool('Bold').blur());
    await act(async () => void fireEvent.focusOut(document.body, { relatedTarget: null }));
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it('sends the swatches past the words when there is no room under a bar below them', async () => {
    wordsAt = box(40, 300, 80, 18);
    buttonAt = 740;
    popHeight = 20;
    render(<Harness />);
    await openWithWords();
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toHaveStyle({ top: '16px' });
  });

  it('keeps the cell and the words through a press between its buttons', async () => {
    render(<Harness />);
    await openWithWords();
    expect(fireEvent.mouseDown(bar()!.querySelector('.v3-wb-sep')!)).toBe(false);
  });

  it('opens the swatches away from the words when the bar is below them', async () => {
    wordsAt = box(20, 300, 80, 18);
    render(<Harness />);
    await openWithWords();
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toHaveStyle({ top: '536px' });
  });

  it('opens the swatches past the words when there is no room over a bar above them', async () => {
    buttonAt = 6;
    render(<Harness />);
    await openWithWords();
    await act(async () => void fireEvent.click(tool('Text colour')));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toHaveStyle({ top: '422px' });
  });

  it('follows the words after a window resize', async () => {
    render(<Harness />);
    await openWithWords();
    expect(bar()).toHaveStyle({ top: '350px' });
    wordsAt = box(300, 300, 80, 18);
    await act(async () => void fireEvent(window, new Event('resize')));
    expect(bar()).toHaveStyle({ top: '250px' });
  });

  it('follows the words after the Activity column is unpinned, and pinned again', async () => {
    render(<Harness />);
    await openWithWords();
    const pin = screen.getByRole('button', { name: 'Pin the Activity column' });
    wordsAt = box(300, 300, 80, 18);
    await act(async () => void fireEvent.click(pin));
    expect(pin).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(bar()).toHaveStyle({ top: '250px' }));
    wordsAt = box(200, 300, 80, 18);
    await act(async () => void fireEvent.click(pin));
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(bar()).toHaveStyle({ top: '150px' }));
  });

  it('stands below the open link field, not over it, when the bar is below the words', async () => {
    wordsAt = box(20, 300, 80, 18);
    render(<Harness />);
    await openWithWords();
    expect(bar()).toHaveStyle({ top: '46px' });
    await act(async () => void fireEvent.click(tool('Attach link')));
    expect(bar()).toHaveStyle({ top: '86px' });
  });

  it('stands below the message about a refused link, not over it', async () => {
    wordsAt = box(20, 300, 80, 18);
    render(<Harness />);
    const { cell } = await openWithWords();
    await act(async () => void fireEvent.click(tool('Attach link')));
    const field = within(cell).getByPlaceholderText(LINK_PLACEHOLDER);
    fireEvent.change(field, { target: { value: 'not a link' } });
    await key(field, 'Enter');
    expect(within(cell).getByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(bar()).toHaveStyle({ top: '106px' }));
  });

  it('leaves when the focus goes to another cell while the words stay selected', async () => {
    render(<Harness />);
    const { cell, editor } = await openWithWords();
    await act(async () => cellAt('Detail, Pre-roll Starts').focus());
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(words(editor)).toBe('Final');
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it('does not show for a selected space', async () => {
    render(<Harness />);
    const { editor } = await openCell();
    await select(editor, 6, 7);
    expect(words(editor)).toBe(' ');
    expect(bar()).not.toBeInTheDocument();
  });

  it('does not show for a selection in the title, in Duration or in the link field', async () => {
    render(<Harness />);
    for (const field of [screen.getByRole('textbox', { name: 'Activity title, row 3' }), screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' })]) {
      await act(async () => void fireEvent.doubleClick(field.closest('td, th')!));
      await act(async () => (field as HTMLInputElement).select());
      expect(bar()).not.toBeInTheDocument();
    }
    const { cell } = await openCell();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Attach link' })));
    const link = within(cell).getByPlaceholderText(LINK_PLACEHOLDER) as HTMLInputElement;
    fireEvent.change(link, { target: { value: 'https://example.org' } });
    await act(async () => link.select());
    expect(bar()).not.toBeInTheDocument();
  });

  it('does not show on a touch keyboard', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const { editor } = await openCell();
    await select(editor, 1, 6);
    expect(words(editor)).toBe('Final');
    // The small bar stays away: on a touch keyboard its tools are the cell bar's (issue 671 G).
    expect(document.querySelector('.v3-wb')).toBeNull();
    expect(within(screen.getByRole('toolbar', { name: 'Cell navigation' })).getByRole('toolbar', { name: 'Format the selected words' })).toBeInTheDocument();
  });

  it('does not show for view-only people, whose cells never open', async () => {
    render(<Harness plan={fixturePlan({ canEdit: false })} />);
    const cell = screen.getByText('Final checks. Hosts to stations.').closest('td')!;
    await act(async () => void fireEvent.doubleClick(cell));
    expect(cell.querySelector('.ProseMirror')).toBeNull();
    const range = document.createRange();
    range.selectNodeContents(cell);
    await act(async () => window.getSelection()!.addRange(range));
    expect(bar()).not.toBeInTheDocument();
  });
});
