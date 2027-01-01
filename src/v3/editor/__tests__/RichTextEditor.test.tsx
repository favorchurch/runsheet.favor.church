/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { StrictMode, useState } from 'react';
import { extractCellUrl } from '@/lib/richText';
import { sameFor } from '@/v3/sync/fieldCells';
import { RichTextEditor } from '../RichTextEditor';

// A loaded runner can take past the 1 s default for debounced saves and searches (250 ms) to settle.
configure({ asyncUtilTimeout: 4000 });

const LINK =
  '<a href="https://charts.favor.church/song1.pdf" data-cell-url="https://charts.favor.church/song1.pdf" target="_blank" rel="noopener noreferrer" class="runsheet-cell-link">https://charts.favor.church/song1.pdf</a>';

/** One of every format the current runsheet cell editor stores. */
const STORED =
  '<p><strong>bold</strong> <em>italic</em> <u>under</u> <s>strike</s> <span style="color: #dc2626">red</span> ' +
  '<span style="background-color: #fef08a">marked</span><br>next line</p>' +
  '<p style="text-align: center">centred</p><p style="text-align: right">right</p>' +
  '<ul><li><p>bullet</p></li></ul><ol><li><p>number</p></li></ol>' +
  LINK;

async function mount(value: string) {
  let editor: Editor | null = null;
  const onChange = jest.fn();
  const onEditor = (e: Editor | null) => {
    editor = e;
  };
  const utils = render(<RichTextEditor label="Detail" value={value} onChange={onChange} onEditor={onEditor} />);
  await waitFor(() => expect(editor).not.toBeNull());
  const rerenderWith = (next: string) => utils.rerender(<RichTextEditor label="Detail" value={next} onChange={onChange} onEditor={onEditor} />);
  return { ...utils, rerenderWith, onChange, editor: () => editor as unknown as Editor };
}

/** Each format, in whichever spelling the schema writes it back (colours may come back as rgb()). */
const FORMATS: Array<[string, RegExp]> = [
  ['bold', /<strong>bold<\/strong>/],
  ['italic', /<em>italic<\/em>/],
  ['underline', /<u>under<\/u>/],
  ['strikethrough', /<s>strike<\/s>/],
  ['text colour', /<span style="color: (?:#dc2626|rgb\(220, 38, 38\));?">red<\/span>/],
  ['highlight', /<span style="background-color: (?:#fef08a|rgb\(254, 240, 138\));?">marked<\/span>/],
  ['line break', /<br>next line/],
  ['centre', /<p style="text-align: center;?">centred<\/p>/],
  ['right', /<p style="text-align: right;?">right<\/p>/],
  ['bulleted list', /<ul><li><p>bullet<\/p><\/li><\/ul>/],
  ['numbered list', /<ol><li><p>number<\/p><\/li><\/ol>/],
];

describe('RichTextEditor', () => {
  it('round-trips every format the current editor stores, and keeps an attached cell link', async () => {
    const { editor, onChange } = await mount(STORED);
    const html = editor().getHTML();
    for (const [name, pattern] of FORMATS) expect({ name, html }).toEqual({ name, html: expect.stringMatching(pattern) });

    // An edit reports the stored form: every format still there, the cell link carried around the editor.
    act(() => {
      editor().commands.setContent(editor().getHTML(), { emitUpdate: true });
    });
    const saved = onChange.mock.calls.at(-1)?.[0] as string;
    for (const [name, pattern] of FORMATS) expect({ name, saved }).toEqual({ name, saved: expect.stringMatching(pattern) });
    expect(extractCellUrl(saved).url).toBe('https://charts.favor.church/song1.pdf');
  });

  it('reads legacy **bold** and ~~italic~~ markers', async () => {
    const { editor } = await mount('Walk-in **loud** then ~~soft~~');
    expect(editor().getHTML()).toBe('<p>Walk-in <strong>loud</strong> then <em>soft</em></p>');
  });

  it('does not report loading as an edit, and takes a new value from outside without reporting it', async () => {
    const { editor, onChange, rerenderWith } = await mount('<p>Mine</p>');
    expect(onChange).not.toHaveBeenCalled();
    rerenderWith('<p>Theirs</p>');
    await waitFor(() => expect(editor().getHTML()).toBe('<p>Theirs</p>'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('formats the selection from the bar and from More', async () => {
    const { editor, onChange } = await mount('<p>Hello</p>');
    const bar = screen.getByRole('toolbar', { name: 'Formatting' });
    expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Bulleted list',
      'More formatting',
    ]);
    act(() => {
      editor().commands.focus();
      editor().commands.selectAll();
    });
    fireEvent.click(within(bar).getByRole('button', { name: 'Bold' }));
    expect(onChange.mock.calls.at(-1)?.[0]).toBe('<p><strong>Hello</strong></p>');

    fireEvent.click(within(bar).getByRole('button', { name: 'More formatting' }));
    const more = screen.getByRole('menu', { name: 'More formatting' });
    expect(within(more).getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Numbered list',
      'Text colour',
      'Highlight',
      'Align left',
      'Align centre',
      'Align right',
      'Clear formatting',
    ]);
    fireEvent.click(within(more).getByRole('menuitem', { name: 'Text colour' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Text colour' })).getByRole('menuitemradio', { name: 'Red' }));
    expect(onChange.mock.calls.at(-1)?.[0]).toMatch(/<span style="color: (?:#dc2626|rgb\(220, 38, 38\));?">/);

    fireEvent.click(within(bar).getByRole('button', { name: 'More formatting' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More formatting' })).getByRole('menuitem', { name: 'Clear formatting' }));
    expect(onChange.mock.calls.at(-1)?.[0]).toBe('<p>Hello</p>');
  });

  it('closes the colour menu with Escape and returns to More', async () => {
    await mount('<p>Hello</p>');
    fireEvent.click(screen.getByRole('button', { name: 'More formatting' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Highlight' }));
    const menu = screen.getByRole('menu', { name: 'Highlight' });
    expect(within(menu).getByRole('menuitemradio', { name: 'No highlight' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Yellow' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Highlight' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More formatting' })).toHaveFocus();
  });

  it('shows the bar only while editing when asked to', async () => {
    render(<RichTextEditor label="Lighting" value="" onChange={jest.fn()} toolbar="focus" />);
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    fireEvent.focus(await screen.findByRole('textbox', { name: 'Lighting' }));
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
  });
});

/** The editor under a host that does as the draft does: a value that reads as the stored one is the stored one again. */
async function mountDrafted(stored: string) {
  let editor: Editor | null = null;
  const onEditor = (e: Editor | null) => {
    editor = e;
  };
  const held = jest.fn();
  const same = sameFor({ columns: [{ key: 'AUDIO', name: 'Audio', kind: 'richText' }] }, 'AUDIO');
  function Drafted() {
    const [value, setValue] = useState(stored);
    const onChange = (typed: string) => {
      const next = same(stored, typed) ? stored : typed;
      held(next);
      setValue(next);
    };
    return <RichTextEditor label="Audio" value={value} onChange={onChange} onEditor={onEditor} />;
  }
  render(<Drafted />);
  await waitFor(() => expect(editor).not.toBeNull());
  const live = () => editor as unknown as Editor;
  /** The transactions of one key: typed text at the caret, or Backspace over the character before it. */
  const type = (text: string) => act(() => live().view.dispatch(live().state.tr.insertText(text)));
  const backspace = () => act(() => live().view.dispatch(live().state.tr.delete(live().state.selection.from - 1, live().state.selection.from)));
  const caretAt = (position: number) => act(() => void live().commands.setTextSelection(position));
  return { editor: live, held, type, backspace, caretAt };
}

describe('RichTextEditor over a draft (runsheet 542)', () => {
  it('keeps a space typed before a corrected letter, with the caret after it', async () => {
    const { editor, held, type, backspace, caretAt } = await mountDrafted('MC2');
    // After the "2".
    caretAt(4);
    type(' ');
    type('a');
    expect(held).toHaveBeenLastCalledWith('<p>MC2 a</p>');

    backspace();
    // The draft counts it as no change.
    expect(held).toHaveBeenLastCalledWith('MC2');
    expect(editor().getHTML()).toBe('<p>MC2 </p>');
    expect(editor().state.selection.from).toBe(5);

    type('n');
    type('d');
    expect(editor().getHTML()).toBe('<p>MC2 nd</p>');
    expect(held).toHaveBeenLastCalledWith('<p>MC2 nd</p>');
  });

  it('keeps the typing history of a legacy value typed and taken back', async () => {
    // A list without paragraphs: the editor shows it, and reports it, with them.
    const stored = '<ul><li>Tithes</li></ul>';
    const { editor, held, type, backspace, caretAt } = await mountDrafted(stored);
    // After "Tithes".
    caretAt(9);
    type('x');
    backspace();
    expect(held).toHaveBeenLastCalledWith(stored);
    expect(editor().state.selection.from).toBe(9);
    expect(editor().can().undo()).toBe(true);
  });

  it('still takes a value that reads differently while a typed space is in the editor', async () => {
    const { editor, rerenderWith, onChange } = await mount('<p>MC2</p>');
    act(() => editor().view.dispatch(editor().state.tr.insertText(' ', 4)));
    onChange.mockClear();
    rerenderWith('<p>MC2 and offering</p>');
    await waitFor(() => expect(editor().getHTML()).toBe('<p>MC2 and offering</p>'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('RichTextEditor with a list at the end (runsheet 742)', () => {
  const LIST_LAST = '<p>Pray</p><ul><li><p>Tithes</p></li><li><p><strong>Next steps</strong></p></li></ul>';
  const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
  afterEach(() => jest.restoreAllMocks());

  // On an iPhone and in Safari Tiptap focuses the editor inside its own focus command.
  it.each([
    ['any other browser', () => undefined],
    ['iPhone', () => jest.spyOn(window.navigator, 'platform', 'get').mockReturnValue('iPhone')],
    ['Safari', () => jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(SAFARI)],
  ])('%s: takes the focus with the caret in the last item, and that is no change', async (_, on) => {
    on();
    let editor: Editor | null = null;
    const onChange = jest.fn();
    render(
      <StrictMode>
        <RichTextEditor label="Detail" value={LIST_LAST} onChange={onChange} onEditor={(e) => void (editor = e)} autoFocus />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Detail' })).toHaveFocus());
    const live = editor as unknown as Editor;
    expect(onChange).not.toHaveBeenCalled();
    expect(live.can().undo()).toBe(false);
    act(() => void live.commands.insertContent('Kept'));
    expect(onChange.mock.calls.at(-1)?.[0]).toMatch(/<strong>Next stepsKept<\/strong><\/p><\/li><\/ul>(<p><\/p>)?$/);
  });

  it('a tool of the bar pressed before the text has the focus works', async () => {
    jest.spyOn(window.navigator, 'platform', 'get').mockReturnValue('iPhone');
    const { editor } = await mount(LIST_LAST);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(screen.getByRole('textbox', { name: 'Detail' })).toHaveFocus();
    expect(editor().isActive('bold')).toBe(true);
  });
});
