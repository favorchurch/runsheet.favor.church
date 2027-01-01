import { Editor } from '@tiptap/react';
import { embedCellUrl, extractCellUrl, legacyValueToHtml, normalizeRichTextValue } from '@/lib/richText';
import { RICH_TEXT_EXTENSIONS } from '@/v3/editor/extensions';
import { sameContent } from '../history/sameContent';
import type { CellWrite, TextCell } from './actions';

/**
 * The format tools over many text cells at once (issue 671 B). One editor that is never on the page reads each cell
 * in turn and runs the same commands the cell editor runs, on all of its text.
 */

/** A command of the editor, as a tool or a key asks for it. */
export type FormatCall = readonly [command: string, args: readonly unknown[]];

const MARK_TOGGLE = /^toggle(Bold|Italic|Underline|Strike)$/;
const LIST_OF: Partial<Record<string, string>> = { toggleBulletList: 'bulletList', toggleOrderedList: 'orderedList' };
const ALIGNS = ['left', 'center', 'right'] as const;

/**
 * The cell editor's schema, without the empty paragraph it keeps after a list: with that paragraph selected too,
 * a cell that is all list would not read as a list.
 */
const EXTENSIONS = RICH_TEXT_EXTENSIONS.map((extension) => (extension.name === 'starterKit' ? extension.configure({ trailingNode: false }) : extension));
/** The same paragraph as a cell was stored with it. */
const TRAILING_EMPTY = /(?:\s*<p(?:\s[^>]*)?>\s*(?:<br[^>]*>)?\s*<\/p>)+\s*$/;

type Commands = Record<string, (...args: readonly unknown[]) => Commands> & { run: () => boolean };

/** Runs `work` with an editor that `load` fills with one cell's words, all of them selected. */
function withEditor<T>(work: (editor: Editor, load: (value: string) => void) => T): T {
  const editor = new Editor({ extensions: EXTENSIONS });
  try {
    return work(editor, (value) => {
      editor.commands.setContent(legacyValueToHtml(extractCellUrl(value).contentHtml).replace(TRAILING_EMPTY, ''), { emitUpdate: false });
      editor.commands.selectAll();
    });
  } finally {
    editor.destroy();
  }
}

/** The new values of the cells the commands change. A toggle goes one way: on, unless every cell has it already. */
export function formatCells(cells: readonly TextCell[], calls: readonly FormatCall[]): CellWrite[] {
  return withEditor((editor, load) => {
    const every = (name: string) =>
      cells.every((cell) => {
        load(cell.value);
        return editor.isActive(name);
      });
    const plan = calls
      // There is nothing on the page to focus.
      .filter(([name]) => name !== 'focus')
      .map(([name, args]) => {
        const mark = MARK_TOGGLE.exec(name)?.[1];
        if (mark) return { name: (every(mark.toLowerCase()) ? 'unset' : 'set') + mark, args, skip: undefined };
        // Turning a list on passes over the cells that are one already: their toggle would take it off.
        const list = LIST_OF[name];
        return { name, args, skip: list && !every(list) ? list : undefined };
      });
    return cells.flatMap(({ id, key, value }): CellWrite[] => {
      load(value);
      const before = editor.getHTML();
      let chain = editor.chain() as unknown as Commands;
      for (const call of plan) if (!call.skip || !editor.isActive(call.skip)) chain = chain[call.name](...call.args);
      chain.run();
      const after = editor.getHTML();
      return sameContent(before, after) ? [] : [[id, key, embedCellUrl(normalizeRichTextValue(after), extractCellUrl(value).url)]];
    });
  });
}

interface Shared {
  marks: Set<string>;
  align: string | null;
  color: string | null;
  highlight: string | null;
}

/** What every one of the cells has: what the tools show as pressed. */
function sharedFormat(cells: readonly TextCell[]): Shared {
  return withEditor((editor, load) => {
    let shared: Shared | undefined;
    for (const cell of cells) {
      load(cell.value);
      const style = editor.getAttributes('textStyle');
      const here: Shared = {
        marks: new Set(['bold', 'italic', 'underline', 'strike', 'bulletList', 'orderedList'].filter((name) => editor.isActive(name))),
        align: ALIGNS.find((align) => editor.isActive({ textAlign: align })) ?? null,
        color: (style.color as string | undefined) ?? null,
        highlight: (style.backgroundColor as string | undefined) ?? null,
      };
      const was: Shared = shared ?? here;
      shared = {
        marks: new Set([...was.marks].filter((name) => here.marks.has(name))),
        align: was.align === here.align ? was.align : null,
        color: was.color === here.color ? was.color : null,
        highlight: was.highlight === here.highlight ? was.highlight : null,
      };
      // Nothing is shared by all: the rest of the cells cannot add to that.
      if (!shared.marks.size && !shared.align && !shared.color && !shared.highlight) break;
    }
    return shared ?? { marks: new Set(), align: null, color: null, highlight: null };
  });
}

/**
 * Stands where the cell's editor stands for the shared format tools, over many cells: it answers what they ask about
 * the selection, and hands each command they run to `run`.
 */
export function standInEditor(cells: readonly TextCell[], run: (calls: FormatCall[]) => void): Editor {
  const shared = sharedFormat(cells);
  const chain = () => {
    const calls: FormatCall[] = [];
    const recorder: object = new Proxy(
      {},
      {
        get: (_, name: string) =>
          name === 'run'
            ? () => {
                run(calls);
                return true;
              }
            : (...args: unknown[]) => {
                calls.push([name, args]);
                return recorder;
              },
      },
    );
    return recorder;
  };
  return {
    isDestroyed: false,
    isFocused: true,
    chain,
    isActive: (name: string | { textAlign: string }) => (typeof name === 'string' ? shared.marks.has(name) : shared.align === name.textAlign),
    getAttributes: () => ({ color: shared.color ?? undefined, backgroundColor: shared.highlight ?? undefined }),
    on: () => undefined,
    off: () => undefined,
  } as unknown as Editor;
}
