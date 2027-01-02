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
// jsdom has no layout: a selection has no line boxes, so opening the swatches moves no table (issue 671, R3-1).
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/bulk/words/styles', () => ({}), { virtual: true });

afterEach(async () => {
  // An open cell holds a history entry: unmounting goes back, and that must land before the next test opens a cell.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 50));
  clearMedia();
  jest.restoreAllMocks();
});

/** The phone's cell bar, and the tools for the selected words in it. */
const bar = () => screen.queryByRole('toolbar', { name: 'Cell navigation' });
const tools = () => screen.queryByRole('toolbar', { name: 'Format the selected words' });
const toolNames = () => within(tools()!).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
const tool = (name: string) => within(tools()!).getByRole('button', { name });
const cellOf = () => screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
const words = (editor: Editor) => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);

/** jsdom has no PointerEvent: a pointer event of the given type at `x`, as a browser sends it. */
const pointer = (target: Element, type: 'pointerdown' | 'pointerup', pointerType: string, x = 0) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return fireEvent(target, event);
};
/** A tap as a phone sends it: the finger goes down and comes up where it was. */
const tap = (target: Element) => {
  pointer(target, 'pointerdown', 'touch');
  return pointer(target, 'pointerup', 'touch');
};

/** Opens the Detail cell as a person on a phone does, and answers with its editor once the editor holds the focus. */
async function openCell(): Promise<Editor> {
  const cell = cellOf();
  fireEvent.doubleClick(cell);
  await waitFor(() => expect(cell.querySelector('.ProseMirror')).toHaveFocus());
  return (cell.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
}
const select = (editor: Editor, from: number, to: number) => act(() => void editor.commands.setTextSelection({ from, to }));

describe('the tools for selected words in the phone cell bar (issue 671 G and H)', () => {
  it('replace the name and the arrows while words are selected, and go back when nothing is', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    expect(bar()).toHaveTextContent('Detail');
    expect(within(bar()!).getByRole('button', { name: 'Next cell' })).toBeInTheDocument();
    expect(tools()).toBeNull();

    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());
    expect(within(bar()!).queryByRole('button', { name: 'Previous cell' })).toBeNull();
    expect(within(bar()!).queryByRole('button', { name: 'Next cell' })).toBeNull();
    expect(within(bar()!).getByRole('button', { name: 'Hide keyboard' })).toBeInTheDocument();
    // First the tools of the desktop bar beside the words, then the rest, in the same order.
    expect(toolNames()).toEqual([
      'Bold', 'Text colour', 'Bulleted list', 'Numbered list', 'Attach link',
      'Italic', 'Underline', 'Strikethrough', 'Highlight', 'Align left', 'Align centre', 'Align right', 'Clear formatting',
    ]);

    await select(editor, 3, 3);
    await waitFor(() => expect(tools()).toBeNull());
    expect(within(bar()!).getByRole('button', { name: 'Next cell' })).toBeInTheDocument();
  });

  it('stand a thin line between Attach link and Italic, as in the pictures, and between no other tools', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    const line = tool('Attach link').nextElementSibling;
    expect(line).toHaveClass('v3-wb-sep');
    expect(line!.nextElementSibling).toBe(tool('Italic'));
    expect(tool('Bold').nextElementSibling).toBe(tool('Text colour'));
  });

  it('press on a tap of the finger, keep the cell focused, and do not run again for the click the browser sends after', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    expect(pointer(tool('Bold'), 'pointerdown', 'touch')).toBe(false);
    pointer(tool('Bold'), 'pointerup', 'touch');
    expect(words(editor)).toBe('Final');
    expect(editor.getHTML()).toContain('<strong>');
    expect(editor.view.dom).toHaveFocus();
    fireEvent.click(tool('Bold'));
    expect(editor.getHTML()).toContain('<strong>');
  });

  it('open the swatches without taking the focus from the cell, so the keyboard stays up', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    tap(tool('Text colour'));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toBeInTheDocument();
    expect(editor.view.dom).toHaveFocus();
    // A swatch is chosen with a tap too, and the words stay selected.
    tap(within(screen.getByRole('dialog', { name: 'Text colour' })).getByRole('radio', { name: 'Red' }));
    expect(screen.queryByRole('dialog', { name: 'Text colour' })).toBeNull();
    expect(editor.getHTML()).toMatch(/color/);
    expect(words(editor)).toBe('Final');
  });

  it('shut the swatches on a press outside them, and leave the focus in the cell', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    tap(tool('Text colour'));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toBeInTheDocument();
    pointer(editor.view.dom, 'pointerdown', 'touch');
    expect(screen.queryByRole('dialog', { name: 'Text colour' })).toBeNull();
    expect(editor.view.dom).toHaveFocus();
    expect(words(editor)).toBe('Final');
  });

  it('shut the swatches when the row of tools scrolls, as the tool they hang from has moved', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    tap(tool('Highlight'));
    expect(screen.getByRole('dialog', { name: 'Highlight' })).toBeInTheDocument();
    fireEvent.scroll(tools()!.querySelector('.v3-cb-scroll')!);
    expect(screen.queryByRole('dialog', { name: 'Highlight' })).toBeNull();
    expect(editor.view.dom).toHaveFocus();
  });

  it('attach a link to the cell the same way as the small bar: the link field opens, and the cell keeps the focus', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    const cell = cellOf();
    tap(tool('Attach link'));
    const field = await screen.findByPlaceholderText(LINK_PLACEHOLDER);
    expect(tool('Attach link')).toHaveAttribute('aria-pressed', 'true');
    // The focus is in the cell's own link field: the cell stays open, its words still selected.
    await waitFor(() => expect(field).toHaveFocus());
    expect(cell).toContainElement(field);
    expect(cell.querySelector('.ProseMirror')).toBeInTheDocument();
    expect(words(editor)).toBe('Final');
  });

  it('shut the swatches on Escape from a hardware keyboard, and keep the cell open', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const cell = cellOf();
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    tap(tool('Text colour'));
    expect(screen.getByRole('dialog', { name: 'Text colour' })).toBeInTheDocument();
    await act(async () => void fireEvent.keyDown(editor.view.dom, { key: 'Escape' }));
    expect(screen.queryByRole('dialog', { name: 'Text colour' })).toBeNull();
    expect(cell.querySelector('.ProseMirror')).toHaveFocus();
    expect(words(editor)).toBe('Final');
  });

  it('open the swatches where they can be seen when there is no room above and the keyboard covers what is below', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    // A phone on its side: 200px left above the keyboard, the tool 130px down, the swatches 160px high.
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: Object.assign(new EventTarget(), { height: 200, width: 844, offsetTop: 0, offsetLeft: 0, scale: 1 }) });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('tc-pop') ? 160 : 0; } });
    jest.spyOn(tool('Text colour'), 'getBoundingClientRect').mockReturnValue({ top: 130, bottom: 174, left: 20, right: 64 } as DOMRect);
    try {
      tap(tool('Text colour'));
      const top = parseFloat(screen.getByRole('dialog', { name: 'Text colour' }).style.top);
      expect(top + 160).toBeLessThanOrEqual(200);
    } finally {
      delete (window as { visualViewport?: unknown }).visualViewport;
      if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
    }
  });

  it('stay away while the key list of a song is open', async () => {
    mockMedia({ touch: true });
    render(<Harness plan={songKeyPlan(fixturePlan({ canEdit: true }))} />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    // A tap on a button leaves the focus in the words, as on an iPhone: the list itself takes it.
    const keyButton = screen.getByRole('button', { name: /^Change key Bb/ });
    pointer(keyButton, 'pointerdown', 'touch');
    await act(async () => void fireEvent.click(keyButton));
    const list = screen.getByRole('dialog', { name: 'Key for this service' });
    expect(list.contains(document.activeElement)).toBe(true);
    await waitFor(() => expect(tools()).toBeNull());
  });

  it('take a scroll of the row for no press: a touch that moved presses nothing', async () => {
    mockMedia({ touch: true });
    render(<Harness />);
    const editor = await openCell();
    await select(editor, 1, 6);
    await waitFor(() => expect(tools()).toBeInTheDocument());

    pointer(tool('Italic'), 'pointerdown', 'touch', 0);
    pointer(tool('Italic'), 'pointerup', 'touch', 60);
    expect(editor.getHTML()).not.toContain('<em>');
    expect(tool('Italic')).toHaveAttribute('aria-pressed', 'false');
  });
});
