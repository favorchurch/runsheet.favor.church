'use client';

import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { embedCellUrl, extractCellUrl, legacyValueToHtml, normalizeRichTextValue } from '@/lib/richText';
import { sameContent } from '@/v3/bulk/history/sameContent';
import { cx } from '@/v3/ui';
import { RICH_TEXT_EXTENSIONS } from './extensions';
import { FormatBar } from './FormatBar';

export interface RichTextEditorProps {
  /** Stored rich text (HTML, or legacy plain text with **bold** and ~~italic~~ markers). */
  value: string;
  /** The stored form of every change: normalised, with any attached cell link kept. */
  onChange: (value: string) => void;
  /** Accessible name of the text area. */
  label: string;
  id?: string;
  describedBy?: string;
  invalid?: boolean;
  /**
   * `always`: the bar sits above the text (Detail). `focus`: only while editing (team notes). `none`:
   * the host draws a shared bar (Bulk edit) and drives it through onEditor.
   */
  toolbar?: 'always' | 'focus' | 'none';
  autoFocus?: boolean;
  /** False: the content takes commands (the cell menu's format tools) but no typing, and raises no keyboard. */
  editable?: boolean;
  /** Keys the host handles first (grid movement). Return true when handled. */
  onKeyDown?: (event: KeyboardEvent, editor: Editor) => boolean;
  /** The live editor, for hosts and tests. */
  onEditor?: (editor: Editor | null) => void;
  className?: string;
}

/**
 * A rich text field on the shared runsheet schema (see extensions.ts) with the V3 formatting bar.
 * Every edit is reported in the stored form, so it is what gets saved. A value from outside that reads
 * differently (Use theirs, a reload, Undo) replaces the content without reporting it back as an edit.
 */
export function RichTextEditor({
  value,
  onChange,
  label,
  id,
  describedBy,
  invalid,
  toolbar = 'always',
  autoFocus = false,
  editable = true,
  onKeyDown,
  onEditor,
  className,
}: RichTextEditorProps) {
  const initial = useRef(extractCellUrl(value));
  // The attached cell link is not part of the editor schema: carry it around the editor.
  const urlRef = useRef(initial.current.url);
  // The value the editor content currently stands for.
  const shownRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onKeyDownRef = useRef(onKeyDown);
  onChangeRef.current = onChange;
  onKeyDownRef.current = onKeyDown;
  const editorRef = useRef<Editor | null>(null);
  // The editor whose first transaction is done.
  const settledRef = useRef<Editor | null>(null);
  const [focused, setFocused] = useState(false);

  const editor = useEditor({
    extensions: RICH_TEXT_EXTENSIONS,
    content: legacyValueToHtml(initial.current.contentHtml),
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'v3-rte-c',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        ...(id ? { id } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(invalid ? { 'aria-invalid': 'true' } : {}),
      },
      handleKeyDown: (_view, event) => {
        const instance = editorRef.current;
        return instance ? (onKeyDownRef.current?.(event, instance) ?? false) : false;
      },
    },
    onUpdate: ({ editor: instance }) => {
      const next = embedCellUrl(normalizeRichTextValue(instance.getHTML()), urlRef.current);
      shownRef.current = next;
      onChangeRef.current(next);
    },
  });
  editorRef.current = editor;

  useEffect(() => {
    if (!editor || editor.isDestroyed || settledRef.current === editor) return;
    settledRef.current = editor;
    // Tiptap adds an empty paragraph after a closing list with the editor's first transaction. On Safari and iOS its focus
    // command sends one from inside another, which then no longer fits the text and throws (runsheet 742). So it is added
    // here, before any focus, and is neither an edit nor an Undo step. An editor that opens with the focus has its caret
    // at the end of the stored text, so in the last item of the list: it is set before the paragraph is there.
    const first = editor.chain().setMeta('addToHistory', false).setMeta('preventUpdate', true);
    (autoFocus ? first.setTextSelection(editor.state.doc.content.size) : first).run();
  }, [autoFocus, editor]);

  useEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor, onEditor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || value === shownRef.current) return;
    const prev = extractCellUrl(shownRef.current);
    const parsed = extractCellUrl(value);
    urlRef.current = parsed.url;
    shownRef.current = value;
    const content = legacyValueToHtml(parsed.contentHtml);
    // A new cell link alone, or a value that reads as what is shown, leaves a typed space, the selection and the typing
    // history: a draft gives the stored value back for a change it does not count (runsheet 542).
    if (parsed.contentHtml !== prev.contentHtml && !sameContent(content, editor.getHTML())) {
      editor.commands.setContent(content, { emitUpdate: false });
      // The typing history starts again: Cmd+Z must not bring the replaced text back as new typing.
      const { doc, plugins, selection } = editor.state;
      // @tiptap/pm is not a dependency of this app: the state's own class is EditorState.
      const EditorState = editor.state.constructor as unknown as { create: (config: Pick<Editor['state'], 'doc' | 'plugins' | 'selection'>) => Editor['state'] };
      editor.view.updateState(EditorState.create({ doc, plugins, selection }));
    }
  }, [editor, value]);

  useEffect(() => {
    if (!autoFocus || !editor || editor.isDestroyed) return;
    // No position: the caret is where the effect above put it.
    editor.commands.focus(null, { scrollIntoView: false });
  }, [autoFocus, editor]);

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
  };

  const showBar = toolbar === 'always' || (toolbar === 'focus' && focused);
  return (
    <div className={cx('v3-rte', invalid && 'v3-rte-bad', className)} onFocus={() => setFocused(true)} onBlur={onBlur}>
      {showBar ? <FormatBar editor={editor} /> : null}
      <EditorContent editor={editor} className="v3-rte-box" />
    </div>
  );
}
