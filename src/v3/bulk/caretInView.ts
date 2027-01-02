/**
 * Keeps the caret's line in view while a note grows in a Bulk edit cell (issue 504). The table scrolls in its wrap. The header
 * row sticks to the top of the wrap, and at 900 px and up the bar is pinned over its bottom, so the room for a line runs from
 * the header row's bottom to the bar's top, or to the wrap's bottom where the bar is not pinned.
 */

/** Clear space kept between the caret's line and the header row or the bottom edge when the table scrolls. */
export const CARET_GAP = 8;

/** Vertical extent in viewport pixels. */
export interface Span {
  top: number;
  bottom: number;
}

export interface CaretRoom {
  /** The header row's bottom. */
  head: number;
  /** The top of the bar where it is pinned over the table, else the table's bottom. */
  edge: number;
}

/**
 * How far to scroll the table, down positive, to keep the caret's line between the header row and the bottom edge. A line
 * already in view does not move. A line cut off by the edge moves until it is CARET_GAP above the edge, never so far that its
 * top passes above the header. On the cell's last line the cell's end also clears the edge. With no caret line (null), the
 * cell's end stands in for it.
 */
export function caretScroll(cell: Span, line: Span | null, room: CaretRoom, lastLine: boolean): number {
  const top = room.head + CARET_GAP;
  const bottom = room.edge - CARET_GAP;
  if (!line) return Math.max(0, cell.bottom - bottom);
  if (line.top < room.head) return line.top - top;
  let by = line.bottom > room.edge ? line.bottom - bottom : 0;
  if (lastLine) by = Math.max(by, cell.bottom - bottom);
  return Math.max(0, Math.min(by, line.top - top));
}

/** The box of a collapsed position: a range's rects, or else the node after the position (an empty line after a break). */
function positionBox(node: Node, offset: number): Span | null {
  const at = document.createRange();
  at.setStart(node, offset);
  const rects = at.getClientRects();
  if (rects.length) {
    const r = rects[rects.length - 1];
    return { top: r.top, bottom: r.bottom };
  }
  if (node.nodeType === Node.TEXT_NODE) {
    // A collapsed range in text can report no rects: take the text after the position, else the text before it.
    const after = document.createRange();
    after.setStart(node, offset);
    after.setEnd(node, node.textContent!.length);
    const first = Array.from(after.getClientRects()).find((r) => r.height > 0);
    if (first) return { top: first.top, bottom: first.bottom };
    const before = document.createRange();
    before.setStart(node, 0);
    before.setEnd(node, offset);
    const last = Array.from(before.getClientRects()).filter((r) => r.height > 0).pop();
    return last ? { top: last.top, bottom: last.bottom } : null;
  }
  const child = node.childNodes[offset] ?? node.childNodes[offset - 1];
  if (!child) return null;
  const around = document.createRange();
  around.selectNode(child);
  const boxes = around.getClientRects();
  // The first line of what follows the position, or the last line of what comes before it.
  const b = node.childNodes[offset] ? boxes[0] : boxes[boxes.length - 1];
  return b && b.height > 0 ? { top: b.top, bottom: b.bottom } : null;
}

/** The blocks that hold a line of their own in the rich text editor. */
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre';

/**
 * True when no text and no line break follows the position in the editor, and no other paragraph or list item follows it, an
 * empty one too: the caret is on its last line (issues 504, 513).
 */
export function isLastLine(editor: Element, node: Node, offset: number): boolean {
  const rest = document.createRange();
  rest.setStart(node, offset);
  rest.setEnd(editor, editor.childNodes.length);
  const after = rest.cloneContents();
  const breaks = Array.from(after.querySelectorAll('br'));
  if (after.textContent || !breaks.every((br) => br.classList.contains('ProseMirror-trailingBreak'))) return false;
  return !Array.from(editor.querySelectorAll(BLOCK)).some((block) => !block.contains(node) && rest.intersectsNode(block));
}

/**
 * Where the caret is in the rich text editor that has the focus: its line in viewport pixels and whether that is the last
 * line. Null when the focus is not in a rich text editor or the line has no box.
 */
export function caretPlace(): { line: Span; lastLine: boolean } | null {
  const editor = document.activeElement;
  const sel = document.getSelection();
  if (!(editor instanceof HTMLElement) || !editor.isContentEditable || !sel?.focusNode || !editor.contains(sel.focusNode)) {
    return null;
  }
  const line = positionBox(sel.focusNode, sel.focusOffset);
  if (!line) return null;
  return { line, lastLine: isLastLine(editor, sel.focusNode, sel.focusOffset) };
}

/**
 * How far to scroll the table, down positive, so the selected words clear the swatches that have opened over them: the last
 * line's bottom ends CARET_GAP above the swatches' top. Never so far that the first line goes above the header, so words
 * whose first line is already there do not move. Words already clear of the swatches do not move the table.
 */
export function swatchScroll(words: Span, swatch: number, head: number): number {
  const by = words.bottom - (swatch - CARET_GAP);
  const limit = words.top - (head + CARET_GAP);
  return Math.max(0, Math.min(by, limit));
}

/** The box of the selected words in `root`, from the top of the first line to the bottom of the last. Null without words there. */
export function selectedWords(root: Element): Span | null {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const within = range.commonAncestorContainer;
  if (!root.contains(within)) return null;
  const texts: Node[] = [];
  if (within.nodeType === Node.TEXT_NODE) texts.push(within);
  else {
    const walk = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) texts.push(node);
  }
  let top = Infinity;
  let bottom = -Infinity;
  for (const node of texts) {
    if (!range.intersectsNode(node)) continue;
    // Only the part of a text node that is selected: a block's own box would reach past its first and last line.
    const part = document.createRange();
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    for (const box of Array.from(part.getClientRects())) {
      if (box.height > 0) {
        top = Math.min(top, box.top);
        bottom = Math.max(bottom, box.bottom);
      }
    }
  }
  return bottom > top ? { top, bottom } : null;
}
