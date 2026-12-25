/**
 * @jest-environment jsdom
 */
import { CARET_GAP, caretPlace, caretScroll, isLastLine } from '../caretInView';

/* Issue 504: the caret's line stays between the header row and the bottom edge while a note is typed. Made-up boxes: jsdom has no
   layout, so the rule takes the boxes as numbers. */

/** A header row ending at 100 and a bar pinned from 600 to the bottom of the table. */
const PINNED = { head: 100, edge: 600 };

describe('caretScroll', () => {
  it('moves a line cut off by a pinned bar until it is CARET_GAP above the bar', () => {
    const by = caretScroll({ top: 80, bottom: 700 }, { top: 590, bottom: 610 }, PINNED, false);
    expect(by).toBe(610 - (PINNED.edge - CARET_GAP));
  });

  it('uses the table bottom as the edge where the bar is not pinned', () => {
    const by = caretScroll({ top: 80, bottom: 900 }, { top: 690, bottom: 710 }, { head: 100, edge: 700 }, false);
    expect(by).toBe(710 - (700 - CARET_GAP));
  });

  it('leaves a line in view alone, even when the cell end is under the bar and the line is not the last', () => {
    expect(caretScroll({ top: 80, bottom: 1200 }, { top: 400, bottom: 420 }, PINNED, false)).toBe(0);
  });

  it('counts a line that touches the header row and the edge as in view', () => {
    expect(caretScroll({ top: 80, bottom: 900 }, { top: 100, bottom: 600 }, PINNED, false)).toBe(0);
  });

  it('scrolls a line above the header row up until it is CARET_GAP below the header', () => {
    expect(caretScroll({ top: 40, bottom: 900 }, { top: 40, bottom: 60 }, PINNED, false)).toBe(40 - (PINNED.head + CARET_GAP));
  });

  it('keeps the top of a line taller than the room in view', () => {
    const by = caretScroll({ top: 80, bottom: 1000 }, { top: 300, bottom: 900 }, PINNED, false);
    expect(by).toBe(300 - (PINNED.head + CARET_GAP));
  });

  it('on the last line also clears the cell end above the bar by CARET_GAP', () => {
    const by = caretScroll({ top: 80, bottom: 600 }, { top: 570, bottom: 590 }, PINNED, true);
    expect(by).toBe(600 - (PINNED.edge - CARET_GAP));
    expect(600 - by).toBeLessThanOrEqual(PINNED.edge - 4);
  });

  it('on the last line does not scroll a short cell that already clears the bar', () => {
    expect(caretScroll({ top: 80, bottom: 300 }, { top: 250, bottom: 270 }, PINNED, true)).toBe(0);
  });

  it('without a caret line moves the cell end above the edge, as before', () => {
    expect(caretScroll({ top: 80, bottom: 650 }, null, PINNED, false)).toBe(650 - (PINNED.edge - CARET_GAP));
  });

  it('without a caret line leaves a cell that already fits alone', () => {
    expect(caretScroll({ top: 80, bottom: 500 }, null, PINNED, false)).toBe(0);
  });
});

describe('isLastLine', () => {
  /** A note of two lines: "line 0", a break, "line 1", a break, then the empty line the caret is on. */
  function note(html: string): HTMLElement {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.innerHTML = '<p>' + html + '</p>';
    document.body.appendChild(editor);
    return editor;
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is true on the empty line after a break, where only the trailing break follows', () => {
    const editor = note('line 0<br>line 1<br><br class="ProseMirror-trailingBreak">');
    const p = editor.querySelector('p')!;
    expect(isLastLine(editor, p, 4)).toBe(true);
  });

  it('is true at the end of typed text with nothing after it', () => {
    const editor = note('line 0<br>last');
    const text = editor.querySelector('p')!.lastChild!;
    expect(isLastLine(editor, text, text.textContent!.length)).toBe(true);
  });

  it('is false at the end of a line that a break follows', () => {
    const editor = note('line 0<br>line 1<br><br class="ProseMirror-trailingBreak">');
    const first = editor.querySelector('p')!.firstChild!;
    expect(isLastLine(editor, first, first.textContent!.length)).toBe(false);
  });

  it('is false in the middle of a line with text after the caret', () => {
    const editor = note('line 0<br>last');
    const first = editor.querySelector('p')!.firstChild!;
    expect(isLastLine(editor, first, 2)).toBe(false);
  });

  /** A rich text editor holding the given blocks as they are, with no wrapping paragraph. */
  function editorWith(html: string): HTMLElement {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.innerHTML = html;
    document.body.appendChild(editor);
    return editor;
  }

  it('is false at the end of a paragraph when an empty paragraph follows it (issue 513)', () => {
    const editor = editorWith('<p>line 0</p><p></p>');
    const text = editor.querySelector('p')!.firstChild!;
    expect(isLastLine(editor, text, text.textContent!.length)).toBe(false);
  });

  it('is false at the end of a list item when an empty list item follows it (issue 513)', () => {
    const editor = editorWith('<ul><li>item 0</li><li></li></ul>');
    const text = editor.querySelector('li')!.firstChild!;
    expect(isLastLine(editor, text, text.textContent!.length)).toBe(false);
  });

  it('is true in an empty last paragraph (issue 513)', () => {
    const editor = editorWith('<p>line 0</p><p></p>');
    const last = editor.querySelectorAll('p')[1];
    expect(isLastLine(editor, last, 0)).toBe(true);
  });

  it('is true at the end of the last list item (issue 513)', () => {
    const editor = editorWith('<ul><li>item 0</li><li>item 1</li></ul>');
    const text = editor.querySelectorAll('li')[1].firstChild!;
    expect(isLastLine(editor, text, text.textContent!.length)).toBe(true);
  });
});

describe('caretPlace', () => {
  /* The line boxes a node draws, as a range over that node reports them: jsdom has no layout. */
  const lineBoxes = new WeakMap<Node, { top: number; bottom: number; height: number }[]>();
  /** The line boxes of a text node, each over the characters [from, to): a range over the text reports the lines it touches. */
  const textLines = new WeakMap<Node, { from: number; to: number; box: { top: number; bottom: number; height: number } }[]>();
  const three = [
    { top: 100, bottom: 120, height: 20 },
    { top: 120, bottom: 140, height: 20 },
    { top: 140, bottom: 160, height: 20 },
  ];
  let original: PropertyDescriptor | undefined;

  beforeEach(() => {
    original = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value(this: Range) {
        if (this.collapsed) return [];
        if (this.startContainer.nodeType === Node.TEXT_NODE) {
          const lines = textLines.get(this.startContainer) ?? [];
          return lines.filter((l) => l.from < this.endOffset && l.to > this.startOffset).map((l) => l.box);
        }
        const child = this.startContainer.childNodes[this.startOffset];
        return child ? lineBoxes.get(child) ?? [] : [];
      },
    });
  });

  afterEach(() => {
    if (original) Object.defineProperty(Range.prototype, 'getClientRects', original);
    else delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
    document.getSelection()?.removeAllRanges();
    document.body.innerHTML = '';
  });

  /** A rich text editor with the focus, holding the given HTML. */
  function focusedEditor(html: string): HTMLElement {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('tabindex', '0');
    Object.defineProperty(editor, 'isContentEditable', { value: true });
    editor.innerHTML = html;
    document.body.appendChild(editor);
    editor.focus();
    return editor;
  }

  it('takes the first line of the text after the caret when that text wraps over several lines', () => {
    const editor = focusedEditor('<p>alpha <span>beta gamma delta</span></p>');
    const p = editor.querySelector('p')!;
    lineBoxes.set(p.querySelector('span')!, three);
    // The caret sits before the span, so its line is the span's first line, not the last.
    document.getSelection()!.collapse(p, 1);
    expect(caretPlace()).toEqual({ line: { top: 100, bottom: 120 }, lastLine: false });
  });

  it('takes the last line of the text before the caret when nothing follows it', () => {
    const editor = focusedEditor('<p>alpha <span>beta gamma delta</span></p>');
    const p = editor.querySelector('p')!;
    lineBoxes.set(p.querySelector('span')!, three);
    document.getSelection()!.collapse(p, p.childNodes.length);
    expect(caretPlace()).toEqual({ line: { top: 140, bottom: 160 }, lastLine: true });
  });

  /** A focused editor holding a text of three lines: characters 0 to 12 on the first, 13 to 25 on the second, the rest on the third. */
  function wrappedText(): { text: Text } {
    const editor = focusedEditor('<p>alpha beta gamma delta epsilon zeta eta</p>');
    const text = editor.querySelector('p')!.firstChild as Text;
    textLines.set(text, [
      { from: 0, to: 13, box: three[0] },
      { from: 13, to: 26, box: three[1] },
      { from: 26, to: text.length, box: three[2] },
    ]);
    return { text };
  }

  it('takes the first line of a wrapped text when the caret is at its start, where the collapsed range reports no rect', () => {
    const { text } = wrappedText();
    document.getSelection()!.collapse(text, 0);
    expect(caretPlace()).toEqual({ line: { top: 100, bottom: 120 }, lastLine: false });
  });

  it('takes the line of the text after the caret when the caret is in the middle of a wrapped text', () => {
    const { text } = wrappedText();
    document.getSelection()!.collapse(text, 15);
    expect(caretPlace()).toEqual({ line: { top: 120, bottom: 140 }, lastLine: false });
  });

  it('takes the last line of a wrapped text when the caret is at its end', () => {
    const { text } = wrappedText();
    document.getSelection()!.collapse(text, text.length);
    expect(caretPlace()).toEqual({ line: { top: 140, bottom: 160 }, lastLine: true });
  });
});
