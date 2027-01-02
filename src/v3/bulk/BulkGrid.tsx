'use client';

import { Bars3Icon, ChevronRightIcon, ClockIcon, PencilSquareIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { RichTextContent } from '@/components/runsheet/RichTextContent';
import { embedCellUrl, extractCellUrl, isRichTextEmpty } from '@/lib/richText';
import { durationInputText } from '@/lib/v3/plan/duration';
import { SECTION_FIELD_KEY, walkRows } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { CellBar, draftCellLabel, useKeyboardInset, useKeyboardOpen, useTouchKeyboard, type CellBarMove } from '@/v3/cell-bar';
import type { DraftCellMark } from '@/v3/draft/model';
import { CELL_MARK_CLASS, CellNote, ROW_MARK_CLASS, RowTag } from '@/v3/draft/ui/marks';
import { SaveBar } from '@/v3/draft/ui/SaveBar';
import { TABLE_FOOT_NOTE } from '@/v3/draft/ui/words';
import { SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import type { EditorServices } from '@/v3/editor/types';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { cellValue, type CellSource } from '@/v3/sync/fieldCells';
import { fieldKey, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { useTitleDraft } from '@/v3/sync/useDrafts';
import { titleToStored, validateLocalField } from '@/v3/sync/values';
import { useViewportFlags } from '@/v3/live-edit/useViewport';
import { findRow, placeFor, rowName, type GridPlace, type RowName } from '@/v3/service-day/place';
import { SET_TIME_HINT, tableHeadings, UNSAVED_HEADING_HINT } from '@/v3/sections/bulk/headings';
import { TableSectionSheet, type TableSheetAsk } from '@/v3/sections/bulk/TableSectionSheet';
import { Button, cx, EmptyValue, Menu, VisuallyHidden } from '@/v3/ui';
import { formatClock, peopleNames } from '@/v3/workspace/model';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { caretPlace, caretScroll } from './caretInView';
import { useBulkGridContext } from './context';
import { markEditorOpened } from './history';
import { DURATION_HINT, moveCell, parseDuration, pendingText, selectionMove, typedCharacter, type CellAt, type CellMove } from './cells';
import { useCellHistory } from './useCellHistory';
import { useDurationDraft } from './useDurationDraft';
import { PEOPLE_PICKER_ATTR, PeoplePicker } from './people/PeoplePicker';
import { peopleCellText, personRoles } from './people/peopleModel';
import { CellLinkChip, CellLinkField } from './links/CellLink';
import { songPickWrites } from '@/v3/songs/key/model';
import { keyEditWrites, OtherServiceKeyOffer } from '@/v3/songs/key';
import type { SongRef } from '@/v3/actions/ServiceActions';
import { useSongDetails } from '@/v3/actions/songDetails';
import { shownActivitySongs, SongLine } from './songs/SongLine';
import { SONG_PICKER_ATTR, SongPicker } from './songs/SongPicker';
import { locateLeft, moreColumnsStep, scrollState, tableColumns, teamEmphasis, type TableColumn } from './layout';
import { BlockHandles, type BlockEnd } from './block/BlockHandles';
import { BlockMenu } from './block/BlockMenu';
import { BlockNote } from './block/BlockNote';
import { clearBlock, namesStay, textCells, type BlockSource } from './block/actions';
import { formatCells, type FormatCall } from './block/formatCells';
import { clipData, takeBlock } from './block/format';
import { cellCount, cellKeyAt, edgesOf, findCell, grownCorner, holdsCell, isOneCell, rectBetween, spokenBlock, type BlockRect } from './block/model';
import { revealCell } from './block/reveal';
import { useBlockDrag } from './block/useBlockDrag';
import { useBlockNote } from './block/useBlockNote';
import { useCellBlock } from './block/useCellBlock';
import { writeClipboard } from './block/writeClipboard';
import './block/styles';
import { CellMenu, type RowAction } from './menu/CellMenu';
import { DeleteQuestion } from './rows/DeleteQuestion';
import { deleteLabel } from './rows/removal';
import type { ClipAction } from './menu/MenuStrip';
import { NOTHING_TO_PASTE, clipboardShortcut, pasteInto, shortcutLetter } from './menu/clipboard';
import { pasteNote, planPaste } from './paste/plan';
import { blockContent, keepCopy, pasteKeyWait, pasteSource, readClipboard, type ClipForms, type PasteSource } from './paste/source';
import { useLongPress } from './menu/useLongPress';
import { dropEdge } from './rows/drag';
import { PinToggle } from './zoom/PinToggle';
import { useTableZoom } from './zoom/useTableZoom';
import { createZoomStore } from './zoom/zoomStore';
import { stickyBottom, stickyTop } from './stickyTop';
import { PhoneWordTools } from './words/PhoneWordTools';
import { useSelectedWords } from './words/useSelectedWords';
import { WordBar } from './words/WordBar';
import { useRowDrag } from './rows/useRowDrag';

/** Text typed before a text cell's editor was up, put at its end in the order typed. "\n" is a line break. */
function typeInto(editor: Editor, text: string) {
  const content = text.split('\n').flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(line ? [{ type: 'text', text: line }] : [])]);
  editor.chain().focus('end').insertContent(content).run();
}

/** Every value the grid reads is the plan's or the draft's: it holds nothing of the field save. */
const NO_SNAPSHOT: FieldSyncSnapshot = { entries: new Map(), lastSavedAt: null, online: true };

/** Writes a style only when it changes: a write on an ancestor of the table restyles every cell of it. */
function setStyle(el: HTMLElement, name: string, value: string) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

export interface BulkGridProps {
  /** Every activity as shown. With the workspace's draft the grid shows the draft's rows instead. */
  rows: readonly PlanActivity[];
  plan: Pick<ServicePlan, 'channelId' | 'columns' | 'serviceStartMinutes' | 'sectionsEnabled' | 'songKeysEnabled'>;
  /** #305: view-only people. Every cell is plain text: nothing to type in, no Add activity. A grid without a draft is the same. */
  readOnly?: boolean;
  /** Rock people search for the People cell (the editor's own service); without it people can be removed but not added. */
  searchPeople?: EditorServices['searchPeople'];
  /** Songs per activity: shown under the activity name and offered in the cell menu. */
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  /** Rock song search for the Song picker; without it an attached song can still be removed. */
  searchSongs?: EditorServices['searchSongs'];
  /** Remembers a song picked here so its title and key show before the plan reloads. */
  onSongPicked?: (song: WorkspaceSong) => void;
  /** Optional override for Add song / Change song from the cell menu. */
  onSong?: (activity: PlanActivity) => void;
}

interface GridColumn {
  key: string;
  label: string;
  kind: 'title' | 'minutes' | 'rich';
}

/** The editable columns in Tab order: activity, minutes, then detail and each team note. */
export function gridColumns(plan: Pick<ServicePlan, 'columns'>): GridColumn[] {
  return tableColumns(plan)
    .filter((column): column is TableColumn & { kind: GridColumn['kind'] } => column.edit !== undefined)
    .map(({ key, label, kind }) => ({ key, label, kind }));
}

/** A cell by activity, so it stays the same cell when a reload moves its row; col is the column of the table. */
type CellRef = { id: number; col: number };
/** A paste as it was asked for: where it starts, the cell selected then, and the paste it may repeat. */
type PasteAsk = { start: CellRef; stood: CellRef; held: { block: string; content: string; from: number } | null };
type At = CellAt;
const cellId = (row: number, col: number) => `${row}:${col}`;
/** Long enough for a text cell's editor to mount and take focus. */
const CARET_SETTLE_MS = 50;
/** Two taps this close on one cell open it (a double-tap; touch screens send no double-click). */
const DOUBLE_TAP_MS = 500;
/** What Safari reports for the Enter that commits an input method's text. */
const COMPOSING_KEY_CODE = 229;
/** With Ctrl or Cmd, these format every text cell of a block. */
const FORMAT_KEYS: Partial<Record<string, string>> = { b: 'toggleBold', i: 'toggleItalic', u: 'toggleUnderline' };

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function parseCell(el: Element | null): At | null {
  const id = el?.closest?.('[data-cell]')?.getAttribute('data-cell');
  if (!id) return null;
  const [row, col] = id.split(':').map(Number);
  return { row, col };
}

const isEditable = (column: TableColumn | undefined): column is TableColumn =>
  column?.kind === 'title' || column?.kind === 'minutes' || column?.kind === 'rich' || column?.kind === 'people';
/** The cells the touch keyboard's Previous and Next bar moves between: People has its own sheet, not the keyboard. */
const takesTyping = (column: TableColumn | undefined): column is TableColumn => isEditable(column) && column.kind !== 'people';

/** Sets a box's text as typing would: React reads the input event. */
function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.setSelectionRange(value.length, value.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Bulk edit on every width (SPEC 13.5 to 13.7, 13.9): the whole plan as a 10-column grid that scrolls
 * both ways inside its own frame, so the app never scrolls sideways. Column headers and Activity stay
 * put; a position bar, "Show more columns" and a soft edge say more columns are to the right.
 *
 * Issue 520: the frame is the page's one scroller. The header and Key roles come before the
 * table inside it, so they leave on a scroll down and keep their place sideways.
 *
 * Issue 351, selecting and editing: a click or tap selects a cell (a 2px outline, no tools). Double-click,
 * double-tap, F2 or typing opens it in place, with its text kept and typing going on the end. Selection
 * and editing are two states: the keys of a selected cell move the selection, the keys of an open cell
 * move the editor. Opening or closing a cell moves nothing else: a closed Activity or Duration cell is
 * the same input the open one is, only read-only, and a closed text cell is the text the editor shows.
 * Browser Back closes an open cell and stays on Bulk edit. A chosen team's column is emphasised and
 * brought next to Activity; the other team columns go quiet and stay editable. A section heading (runsheet 255)
 * is a row on the sunk ground: its Duration holds its set time, which only the section sheet changes. Every
 * change joins the runsheet's draft (runsheet 542) and nothing is stored until Save: a changed cell is marked, one that was not
 * stored is red with "!". On a touch keyboard the cell bar sits on the keyboard. The frame takes pans only.
 */
export function BulkGrid({ rows: stored, plan, readOnly: viewOnly = false, searchPeople, songs: storedSongs, searchSongs, onSongPicked, onSong }: BulkGridProps) {
  const { view, now, shift = 0, prepDay, prepEdit, offline, history, setTools, zoom, lead, draft: given, channelId, place } = useBulkGridContext();
  // Runsheet 542: the grid shows the draft and writes to it. Without one there is nothing to write to.
  const draft = viewOnly ? undefined : given;
  const openSongDetails = useSongDetails();
  const readOnly = draft === undefined;
  const rows = draft ? draft.rows : stored;
  const songs = draft ? draft.songs : storedSongs;
  /** Saving, or a kept draft not answered yet: nothing can be typed or changed. */
  const locked = draft?.locked ?? false;
  /** Sections can be made and changed: the runsheet can hold them, and this person may edit (runsheet 255). */
  const sectionsOn = !readOnly && plan.sectionsEnabled === true;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** Drops what was typed since the open cell was opened (Escape, with a draft). */
  const dropTyped = useRef<(() => void) | null>(null);
  /** Ends the step being typed into, in whichever history takes it. */
  const seal = useCallback(() => {
    history.seal();
    draftRef.current?.seal();
  }, [history]);
  // Without a workspace around it (a test, a fixture) the grid keeps its own zoom.
  const [ownZoom] = useState(createZoomStore);
  const zoomStore = zoom ?? ownZoom;
  const table = useMemo(() => tableColumns(plan), [plan]);
  const cells = useRef(new Map<string, HTMLElement>());
  const fields = useRef(new Map<string, HTMLInputElement | HTMLTextAreaElement>());
  const heads = useRef(new Map<string, HTMLTableCellElement>());
  const frameRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const thumbRef = useRef<HTMLElement>(null);
  /** The shade down the right edge: a box beside the scroller, so that moving it restyles nothing of the table. */
  const shadeRef = useRef<HTMLElement>(null);
  /** Where the offline workspace draws its notice strip (issue 520, S1), the height it has, and the last scroll seen. */
  const stripRef = useRef<HTMLDivElement>(null);
  const noticeHeight = useRef(0);
  const scrollAt = useRef(0);
  const barRef = useRef<HTMLDivElement>(null);
  /** The selected cell. It holds focus until it is opened. */
  const [sel, setSel] = useState<CellRef | null>(null);
  /** The selected cell is open for typing. */
  const [editing, setEditing] = useState(false);
  /** A key typed on a selected People cell: it starts the picker's search. */
  const [peopleQuery, setPeopleQuery] = useState<string | undefined>();
  /** Why the open cell cannot be left (a Duration that is not a duration). */
  const [problem, setProblem] = useState<string | null>(null);
  /** The closed cell whose menu is open (M1). It stays selected. With `block`, the menu is the whole block's. */
  const [menu, setMenu] = useState<(CellRef & { block?: boolean }) | null>(null);
  /** The open section sheet. */
  const [sheet, setSheet] = useState<TableSheetAsk | null>(null);
  /** The rows a delete asks about (runsheet 756), by id, and the cell whose menu asked. */
  const [asking, setAsking] = useState<{ ids: number[]; from: CellRef } | null>(null);
  /** The cell that takes the focus back as the question closes. */
  const askedFrom = useRef<HTMLElement | null>(null);
  /** The activity whose Song picker is open (R2). */
  const [songFor, setSongFor] = useState<number | null>(null);
  /** Whether the open text cell's link field ("Paste a link, then Enter") is open (R3). */
  const [linkOpen, setLinkOpen] = useState(false);
  /** The block of cells that starts from the selected one (issue 671 A), and the copied mark (M5). */
  const cellBlock = useCellBlock({ rows, table, sel, editing, held: asking !== null, tableRef, wrapRef });
  const { setCopied } = cellBlock;
  /** What a block action left as it was (issue 671 C), said at the block. */
  const { note: blockNote, say } = useBlockNote();
  /** A click that only ends a drag or a Shift+click: it is no click on a cell. */
  const swallowClick = useRef(false);
  /** Why a paste did not go in, said on its cell until another is selected. */
  const [notice, setNotice] = useState<(CellRef & { text: string }) | null>(null);
  /** A cell to select, or open, once its row is in the table: after an insert, a move or a delete. */
  const [landing, setLanding] = useState<(CellRef & { open?: boolean }) | null>(null);
  /** A move between cells is under way: the cell being left reports focus going nowhere for a moment. */
  const moving = useRef(false);
  /** A cell is being opened: focusing its box is part of that, not a second request to open it. */
  const opening = useRef(false);
  const lastTap = useRef({ key: '', time: 0 });
  /** A character typed on a selected text cell, put in once its editor is up. */
  const typed = useRef<string | null>(null);
  /** A text cell was opened and no key has come from its editor yet: see onArrivingKey. */
  const arriving = useRef(false);
  /** The open text cell's editor: the shared formatting bar drives it (issue 322). */
  const [editor, setEditor] = useState<Editor | null>(null);
  const onEditor = useCallback((next: Editor | null) => {
    if (next) markEditorOpened(next);
    setEditor(next);
  }, []);
  /** Puts what was typed before the editor was ready into it. */
  const putTyped = useCallback(() => {
    const text = typed.current;
    if (text === null || !editor || editor.isDestroyed) return;
    typed.current = null;
    typeInto(editor, text);
  }, [editor]);
  const touch = useTouchKeyboard();
  const selKind = (sel && table[sel.col]?.kind) || undefined;
  const peopleOpen = editing && selKind === 'people';
  const applySongKey = (activity: PlanActivity, nextKeys: string) => {
    const writes = keyEditWrites(activity, nextKeys);
    draft?.onKeySet?.(activity.id, activity.songItemId, nextKeys);
    if (draft?.setMany) draft.setMany(activity.id, writes);
    else {
      seal();
      for (const [field, value] of writes) edit(activity, field, value);
      seal();
    }
  };
  const songOpen = !readOnly && songFor !== null;
  // People has its own sheet: the cell bar is for the cells that take the keyboard.
  const keyboard = touch && editing && sel !== null && !peopleOpen && !songOpen;
  const inset = useKeyboardInset(keyboard);
  const peopleInset = useKeyboardInset(touch && (peopleOpen || songOpen));

  const selRow = sel ? rows.findIndex((row) => row.id === sel.id) : -1;
  const selAt: At | null = sel && selRow >= 0 ? { row: selRow, col: sel.col } : null;
  const selColumn = selAt ? table[selAt.col] : undefined;
  const selActivity = selAt ? rows[selAt.row] : undefined;
  const isHere = (row: number, col: number) => selAt?.row === row && selAt.col === col;
  /** Struck through until Save: it stays where it was, and takes no change. */
  const isDeleted = (activity: PlanActivity | undefined) => activity !== undefined && Boolean(draft?.rowMarks.get(activity.id)?.deleted);
  /** A heading's Duration holds its set time: nothing is typed, pasted or cleared there. */
  const isSetTime = (at: At) => table[at.col]?.kind === 'minutes' && rows[at.row]?.section !== undefined;
  /** A cell of a heading that takes no typing: it is selected and never opened. */
  const shut = (at: At) => {
    const activity = rows[at.row];
    if (activity?.section === undefined) return false;
    // A heading only the draft holds takes its title and set time; the rest after a Save.
    return isSetTime(at) || (table[at.col]?.kind !== 'title' && Boolean(draft?.newHeading(activity.id)));
  };
  /** A cell that opens: People only when the activity has a person column to edit. */
  const opens = (at: At) => {
    const column = table[at.col];
    return isEditable(column) && !isDeleted(rows[at.row]) && !shut(at) && !(column.kind === 'people' && rows[at.row]?.people.length === 0);
  };

  // A reload can remove the selected row, or take editing away: nothing stays selected or open.
  useLayoutEffect(() => {
    if (sel && !rows.some((row) => row.id === sel.id)) {
      setSel(null);
      setEditing(false);
      // A Save gave the selected new row its real id: it is selected again, where focus went with it.
      const made = draft?.resolve(sel.id);
      if (made !== undefined && made !== sel.id && document.activeElement === document.body) setLanding({ id: made, col: sel.col });
    }
    if (menu && !rows.some((row) => row.id === menu.id)) setMenu(null);
    if (songFor !== null && !rows.some((row) => row.id === songFor)) setSongFor(null);
    if (sheet && !rows.some((row) => row.id === sheet.id)) setSheet(null);
    // Nothing it asks about is left to delete.
    if (asking && askedRows(asking.ids).length === 0) setAsking(null);
    // Only a new set of rows can remove a cell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  useLayoutEffect(() => {
    if (!readOnly) return;
    setSel(null);
    setEditing(false);
    setMenu(null);
    setSongFor(null);
    setSheet(null);
    setAsking(null);
    setLinkOpen(false);
  }, [readOnly]);
  // A Save on its way closes whatever could be typed in. The selection stays.
  useLayoutEffect(() => {
    if (!locked) return;
    setEditing(false);
    setMenu(null);
    setSongFor(null);
    setSheet(null);
    setLinkOpen(false);
    typed.current = null;
  }, [locked]);

  const settle = () => {
    moving.current = true;
    window.setTimeout(() => {
      moving.current = false;
    }, 0);
  };

  const focusCell = (at: At, options?: FocusOptions) => cells.current.get(cellId(at.row, at.col))?.focus(options);

  /** Selects a cell and holds focus on it; whatever was open closes. */
  const select = (at: At, options?: FocusOptions) => {
    const row = rows[at.row];
    if (!row) return;
    settle();
    setSel((prev) => (prev && prev.id === row.id && prev.col === at.col ? prev : { id: row.id, col: at.col }));
    setEditing(false);
    setProblem(null);
    setNotice(null);
    setPeopleQuery(undefined);
    setLinkOpen(false);
    typed.current = null;
    cellBlock.end();
    focusCell(at, options);
  };

  /** Opens a cell for typing, caret at the end. A text cell's editor takes focus as it mounts. */
  const open = (at: At, options: { text?: string; clear?: boolean } = {}): boolean => {
    const row = rows[at.row];
    const column = table[at.col];
    if (!row || !opens(at) || readOnly || locked) return false;
    if (!(editing && isHere(at.row, at.col))) dropTyped.current = draft?.mark() ?? null;
    settle();
    setSel((prev) => (prev && prev.id === row.id && prev.col === at.col ? prev : { id: row.id, col: at.col }));
    setEditing(true);
    cellBlock.end();
    setProblem(null);
    setNotice(null);
    setSongFor(null);
    setLinkOpen(false);
    if (column.kind === 'people') {
      setPeopleQuery(options.text);
      return true;
    }
    if (column.kind === 'rich') {
      const again = editing && isHere(at.row, at.col);
      // Already open and its editor up: a key that still reached the cell goes in at the end.
      if (again && editor && !editor.isDestroyed) {
        if (options.text) editor.chain().focus('end').insertContent({ type: 'text', text: options.text }).run();
        return true;
      }
      // Keys pressed before the editor is up all go in, in order.
      typed.current = pendingText(typed.current, options.text, again);
      arriving.current = true;
      return true;
    }
    // An input opens at once, inside the tap or key press: a phone raises its keyboard only then.
    const el = fields.current.get(cellId(at.row, at.col));
    if (el) {
      opening.current = true;
      el.readOnly = false;
      el.focus();
      opening.current = false;
      if (options.clear) setFieldValue(el, '');
      else el.setSelectionRange(el.value.length, el.value.length);
      if (options.text) setFieldValue(el, el.value + options.text);
    }
    return true;
  };

  /** Closes the open cell, keeping its text. The selection stays. */
  const close = (refocus: boolean) => {
    if (!editing) return;
    settle();
    setEditing(false);
    setProblem(null);
    setPeopleQuery(undefined);
    setLinkOpen(false);
    typed.current = null;
    if (refocus && selAt) focusCell(selAt);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const giveCellStep = useCellHistory(editing, () => closeRef.current(true));

  // The workspace bar knows the open cell: Undo closes it before it changes the table, and a text cell shows the format
  // tools there, only then (B2). A text cell is open before its editor is up: the tools show at once and take the
  // editor when it arrives.
  const cellOpen = editing && !readOnly && selColumn !== undefined;
  const textOpen = cellOpen && selColumn?.kind === 'rich';
  // Issue 671 G: on a phone the tools for selected words take the cell bar's name and arrows, while the words are selected.
  const wordsSelected = useSelectedWords(keyboard && textOpen ? editor : null);
  const toolsColumn = textOpen ? selColumn.label : undefined;
  const toolsActivity = textOpen && selActivity ? selActivity.titleText || 'Untitled activity' : undefined;
  const toggleLinkRef = useRef(() => undefined);
  toggleLinkRef.current = () => {
    setLinkOpen((prev) => {
      if (prev) editor?.commands.focus(undefined, { scrollIntoView: false });
      return !prev;
    });
  };
  useLayoutEffect(() => {
    setTools(
      cellOpen
        ? {
            formatting: textOpen,
            editor: textOpen ? editor : null,
            column: toolsColumn,
            activity: toolsActivity,
            closeCell: () => closeCellRef.current(),
            link: textOpen ? { open: linkOpen, toggle: () => toggleLinkRef.current() } : undefined,
          }
        : null,
    );
  }, [setTools, cellOpen, textOpen, editor, toolsColumn, toolsActivity, linkOpen]);
  useEffect(() => () => setTools(null), [setTools]);

  // Edits made in one cell, one visit to it, are one step. Moving to another cell or closing this one ends it.
  const stepKey = selAt ? cellId(selAt.row, selAt.col) : null;
  useEffect(() => seal(), [seal, stepKey, editing]);

  useEffect(() => putTyped(), [putTyped]);

  // Focus leaving the open cell for anywhere but the shared bar closes it. The cell's own blur covers most
  // moves; this covers focus that went to the bar first and then elsewhere.
  useEffect(() => {
    if (!editing) return;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest || moving.current) return;
      if (target.closest('[' + SHARED_BAR_ATTR + '], [' + PEOPLE_PICKER_ATTR + '], [' + SONG_PICKER_ATTR + ']') || tableRef.current?.contains(target)) return;
      closeRef.current(false);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [editing]);

  // ---- sideways position: Activity's shadow, Show more columns, edge shade, position bar ----------
  const syncScroll = useCallback(() => {
    const wrap = wrapRef.current;
    const frame = frameRef.current;
    if (!wrap || !frame) return;
    const state = scrollState(wrap.scrollLeft, wrap.scrollWidth, wrap.clientWidth);
    frame.toggleAttribute('data-scrolled', state.scrolled);
    frame.toggleAttribute('data-end', state.end);
    frame.toggleAttribute('data-fits', state.fits);
    // Issue 520: what keeps its place sideways is as wide as the frame shows; the edge shade starts under the headings.
    // This runs on every scroll: nothing the table inherits is written unless it changed.
    if (wrap.clientWidth) setStyle(frame, '--v3-bk-cw', wrap.clientWidth + 'px');
    const heading = tableRef.current?.querySelector('thead th');
    if (heading && shadeRef.current) setStyle(shadeRef.current, 'top', Math.max(0, heading.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top) + 'px');
    // What scrollIntoView keeps a selected cell under.
    setStyle(frame, '--v3-bk-cover', stickyTop(wrap) + 'px');
    if (thumbRef.current) {
      thumbRef.current.style.left = state.thumbLeft + '%';
      thumbRef.current.style.width = state.thumbWidth + '%';
    }
  }, []);

  useLayoutEffect(() => {
    syncScroll();
    window.addEventListener('resize', syncScroll);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncScroll) : null;
    const wrap = wrapRef.current;
    // Its children too: Key roles opening above the table moves the headings down.
    if (observer && wrap) for (const el of [wrap, ...wrap.children]) observer.observe(el);
    return () => {
      window.removeEventListener('resize', syncScroll);
      observer?.disconnect();
    };
  }, [syncScroll]);

  const scrollWrapTo = useCallback(
    (left: number, smooth: boolean, top?: number) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const behavior: ScrollBehavior = smooth && !reducedMotion() ? 'smooth' : 'auto';
      if (typeof wrap.scrollTo === 'function') wrap.scrollTo({ left, top, behavior });
      else {
        wrap.scrollLeft = left;
        if (top !== undefined) wrap.scrollTop = top;
      }
      syncScroll();
    },
    [syncScroll],
  );

  // Zoom and the pin (issue 351, Z1 to Z6): the table is scaled, so its sizes are read at the scale it has now.
  const pinned = useTableZoom({ wrapRef, tableRef, store: zoomStore, onChange: syncScroll });
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  /** What Activity covers of the screen: nothing once it is not pinned. */
  const stickyWidth = () => (pinnedRef.current ? (heads.current.get(TITLE_FIELD_KEY)?.offsetWidth ?? 0) * zoomStore.get().scale : 0);

  // Choosing a team brings its column next to Activity: at once when the grid opens with a team
  // chosen, with a smooth scroll when the team changes here (none under reduced motion).
  const located = useRef(false);
  useLayoutEffect(() => {
    const first = !located.current;
    located.current = true;
    const column = table.find((c) => teamEmphasis(c, view) === 'hit');
    const th = column ? heads.current.get(column.key) : undefined;
    if (!th) return;
    scrollWrapTo(locateLeft(th.offsetLeft * zoomStore.get().scale, stickyWidth()), !first);
    // The column is located when the team changes, never when the plan reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const showMore = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    scrollWrapTo(wrap.scrollLeft + moreColumnsStep(wrap.clientWidth, stickyWidth()), true);
  };

  // The selected cell is kept in view (clear of the sticky header and Activity column), also once a
  // text cell's editor has mounted and taken focus.
  const selKey = selAt ? cellId(selAt.row, selAt.col) : null;
  /** A cell whose menu opened is where the person pressed it: the table does not move under the menu (C23). */
  const menuOpen = useRef(false);
  menuOpen.current = menu !== null;
  /** The cell Ctrl+Home selected: the table went to its very top, and the selection's own scroll would undo that. */
  const stays = useRef<string | null>(null);
  useEffect(() => {
    const stay = stays.current === selKey;
    stays.current = null;
    if (!selKey || stay || menuOpen.current) return;
    // After the editor's own focus scroll, which ignores the sticky column's margin.
    const timer = window.setTimeout(() => {
      const el = tableRef.current?.querySelector('[data-cell="' + selKey + '"]');
      if (el) reveal(el);
    }, CARET_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [selKey, editing]);

  const reveal = (el: Element) => revealCell(el, wrapRef.current, pinnedRef.current ? heads.current.get(TITLE_FIELD_KEY) : null);

  // Issue 670: where the person is, for the service of the day they switch to; and, switched here, the same place.
  const readPlace = (): GridPlace | null => {
    const wrap = wrapRef.current;
    if (!wrap) return null;
    const edge = wrap.getBoundingClientRect().top + stickyTop(wrap);
    const lines = [...(tableRef.current?.querySelectorAll<HTMLElement>('tbody tr[data-row]') ?? [])];
    const selected = selAt && lines[selAt.row];
    // The selected row leads, while it is on screen: it is the one being worked on.
    const seen = (line: HTMLElement) => line.getBoundingClientRect().bottom > edge && line.getBoundingClientRect().top < wrap.getBoundingClientRect().bottom;
    const line = selected && seen(selected) ? selected : lines.find((one) => one.getBoundingClientRect().bottom > edge);
    const cell = selAt && rowName(rows, rows[selAt.row].id);
    return {
      selected: selAt && cell ? { row: cell, column: table[selAt.col].key } : null,
      row: line ? rowName(rows, rows[Number(line.dataset.row)]?.id) : null,
      top: line?.getBoundingClientRect().top ?? 0,
      scrollTop: wrap.scrollTop,
      scrollLeft: wrap.scrollLeft,
    };
  };
  const readPlaceRef = useRef(readPlace);
  readPlaceRef.current = readPlace;
  useLayoutEffect(() => {
    if (!place) return;
    const read = () => readPlaceRef.current();
    place.current = read;
    return () => {
      if (place.current === read) place.current = null;
    };
  }, [place]);
  useLayoutEffect(() => {
    const from = channelId === undefined ? null : placeFor(channelId)?.table;
    const wrap = wrapRef.current;
    if (!from || !wrap) return;
    const lineOf = (name: RowName | null) => {
      const at = name ? findRow(rows, name) : -1;
      return { at, line: at < 0 ? null : tableRef.current?.querySelector<HTMLElement>('tbody tr[data-row="' + at + '"]') };
    };
    const { line } = lineOf(from.row);
    wrap.scrollLeft = from.scrollLeft;
    wrap.scrollTop = line ? wrap.scrollTop + line.getBoundingClientRect().top - from.top : from.scrollTop;
    const col = from.selected ? table.findIndex((column) => column.key === from.selected!.column) : -1;
    const { at } = lineOf(from.selected?.row ?? null);
    if (at >= 0 && col >= 0) select({ row: at, col }, { preventScroll: true });
    syncScroll();
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Where a line stops showing at the bottom: the bar's top where it is pinned over the table, else the frame's. */
  const roomEdge = (wrap: HTMLElement) => {
    const bar = wrap.querySelector<HTMLElement>('.v3-bk-foot');
    const pinnedBar = bar && parseFloat(getComputedStyle(bar).bottom) === 0 ? bar : null;
    return pinnedBar ? pinnedBar.getBoundingClientRect().top : wrap.getBoundingClientRect().bottom;
  };
  /** A cell growing as it is typed in, or a line break, keeps the caret's line in view (issue 504). */
  const keepCaretInView = () => {
    const wrap = wrapRef.current;
    const cell = document.activeElement?.closest('td, th');
    if (!wrap || !cell || !wrap.contains(cell)) return;
    const place = caretPlace();
    // A title or Duration box is its own line, and its cell's end still clears the edge below.
    const field = fieldLine();
    const by = caretScroll(
      cell.getBoundingClientRect(),
      place?.line ?? field,
      // Where the headings stick. Until they do, they ride down the scroll with the line and never close on it.
      { head: stickyBottom(wrap), edge: roomEdge(wrap) },
      place?.lastLine ?? field !== null,
    );
    if (by) wrap.scrollTop += by;
  };
  /** The focused title or Duration box, which stands for the caret's line there. */
  const fieldLine = () => {
    const el = document.activeElement;
    return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.getBoundingClientRect() : null;
  };

  // ---- the on-screen keyboard: the grid ends at the cell bar, the tab bar and View button hide ----
  /** The first bring-into-view after the keyboard comes up: a later change of the room does not cancel it. */
  const firstLook = useRef(0);
  useLayoutEffect(() => {
    const host = frameRef.current?.closest<HTMLElement>('.v3-ws-bulk');
    if (!host || !keyboard) return;
    return () => {
      window.cancelAnimationFrame?.(firstLook.current);
      host.style.removeProperty('--v3-kb-h');
    };
  }, [keyboard]);
  // The frame is shorter with the keyboard up, and the header stays in its scroll (issue 520). As the keyboard comes
  // up the line being typed is brought above the cell bar. A later change of the room moves the table only for a line
  // that change itself covers, as with the notice strip: one the person scrolled away stays away. The inset also
  // changes as a phone pans its visual viewport, which must not pull the table back to the caret.
  useLayoutEffect(() => {
    const host = frameRef.current?.closest<HTMLElement>('.v3-ws-bulk');
    const wrap = wrapRef.current;
    if (!keyboard || !host || !wrap) return;
    const cameUp = !host.style.getPropertyValue('--v3-kb-h');
    const before = roomEdge(wrap);
    host.style.setProperty('--v3-kb-h', (barRef.current?.offsetHeight ?? 0) + inset + 'px');
    if (cameUp) {
      firstLook.current = window.requestAnimationFrame?.(keepCaretInView) ?? 0;
      return;
    }
    const line = caretPlace()?.line ?? fieldLine();
    if (line && line.top >= stickyBottom(wrap) && line.bottom <= before && line.bottom > roomEdge(wrap)) keepCaretInView();
    // Run again only when the keyboard's room changes; what it calls reads the page as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboard, inset]);

  /**
   * The notice strip sticks over the top of the table (issue 520, S1), and what sticks under it moves down by its
   * height. Once the table is scrolled, the rows on screen stay where they are when the strip appears, goes or changes
   * height, unless a taller one would cover the line being typed, which then stays in view.
   */
  const noticeChanged = () => {
    const strip = stripRef.current;
    const wrap = wrapRef.current;
    const frame = frameRef.current;
    if (!strip || !wrap || !frame) return;
    const height = strip.offsetHeight;
    const by = height - noticeHeight.current;
    if (!by) return;
    noticeHeight.current = height;
    frame.style.setProperty('--v3-bk-notice', height + 'px');
    // A shorter strip at the end of the scroll has had it cut short already: count from where it was.
    const cut = by < 0 && wrap.scrollTop >= wrap.scrollHeight - wrap.clientHeight - 1;
    const from = cut ? scrollAt.current : wrap.scrollTop;
    if (from > 0) wrap.scrollTop = from + by;
    scrollAt.current = wrap.scrollTop;
    if (by < 0 || !document.activeElement?.closest('[data-editing]')) return;
    const line = caretPlace()?.line ?? fieldLine();
    const covered = stickyBottom(wrap);
    // Only a line that this change covered: one the person had scrolled away stays away.
    if (line && line.top < covered && line.bottom > covered - by) keepCaretInView();
  };
  const noticeChangedRef = useRef(noticeChanged);
  noticeChangedRef.current = noticeChanged;
  const hasLead = Boolean(lead);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => noticeChangedRef.current());
    observer.observe(strip);
    return () => observer.disconnect();
  }, [hasLead]);

  // ---- editing ------------------------------------------------------------------------------
  const source: CellSource = { snapshot: NO_SNAPSHOT, columns: plan.columns, songs };
  const valueOf = (activity: PlanActivity, key: string) => cellValue(activity, key, source);
  /** The edits of one cell while it is open are one step of the draft (B4). */
  const edit = (activity: PlanActivity, key: string, value: string) => {
    if (!locked) draft?.set(activity.id, key, value);
  };

  /** An open Duration that is not a duration cannot be left by committing: it says so and stays open (A5). */
  const heldByDuration = (): boolean => {
    if (!editing || !selAt || table[selAt.col].kind !== 'minutes') return false;
    const el = fields.current.get(cellId(selAt.row, selAt.col));
    if (!el || parseDuration(el.value) !== null) return false;
    setProblem(DURATION_HINT);
    return true;
  };

  /** Closes the open cell for a table step. A Duration that is not a duration stays open and says why (A5). */
  const closeCellRef = useRef<() => boolean>(() => true);
  closeCellRef.current = () => {
    if (heldByDuration()) return false;
    close(true);
    return true;
  };

  /**
   * Moves to the cell a key leads to. Tab and Shift+Tab out of an open cell open the next one. Enter commits the open cell and
   * only selects the one below, as in a spreadsheet (A3: "Enter commits and moves down"), and a selected cell only selects.
   */
  const go = (from: At, key: CellMove): boolean => {
    const target = moveCell(from, key, { rows: rows.length, cols: table.length });
    if (!target) return false;
    if (heldByDuration()) return true;
    if (editing && key !== 'Enter' && opens(target)) open(target);
    else select(target);
    return true;
  };

  /** Section timing from a heading's Duration: the sheet, whose Done joins the draft. */
  const openTiming = (at: At) => {
    const row = rows[at.row];
    // Already open: the second event of a double-click must not take focus back out of it.
    if (sheet || !sectionsOn || locked || !row || !isSetTime(at) || isDeleted(row) || heldByDuration()) return;
    select(at);
    setSheet({ id: row.id, mode: 'timing' });
  };

  /** Enter, F2 or a double-click on a cell that is only selected. Typing puts nothing on a heading's Duration. */
  const activate = (at: At, text?: string) => {
    if (!isSetTime(at)) open(at, { text });
    else if (text === undefined) openTiming(at);
  };

  /** Values written into one activity's cells as one step for Undo: a paste, or everyone taken off. */
  const setValues = (activity: PlanActivity, writes: ReadonlyArray<readonly [string, string]>) => {
    const changed = writes.filter(([key, value]) => valueOf(activity, key) !== value);
    if (changed.length === 0) return;
    // Read at the time: a paste waits for the clipboard, and a Save may have started meanwhile.
    const now = draftRef.current;
    if (now && !now.locked) now.setMany(activity.id, changed);
  };

  /** Everyone on the activity goes, from every person column, as one step for Undo. */
  const clearPeople = (activity: PlanActivity) => setValues(activity, activity.people.map((cell) => [cell.key, ''] as const));

  /** Whether Clear contents has something to do: what Delete would empty on this cell, and only where it is filled. */
  const canClear = (at: At) => {
    const column = table[at.col];
    const activity = rows[at.row];
    if (locked || shut(at) || isDeleted(activity)) return false;
    if (column.kind === 'rich') return !isRichTextEmpty(valueOf(activity, column.key));
    if (column.kind === 'people') return activity.people.some((cell) => valueOf(activity, cell.key) !== '');
    if (column.kind === 'title') return activity.titleText.trim() !== '';
    return column.kind === 'minutes';
  };

  /** Delete or Backspace on a selected cell empties it. */
  const clear = (at: At) => {
    const column = table[at.col];
    const activity = rows[at.row];
    if (shut(at)) return;
    if (column.kind === 'rich') edit(activity, column.key, '');
    // Everyone on the activity goes, from every person column; Undo brings them back as one step.
    else if (column.kind === 'people') clearPeople(activity);
    // A title or a duration is never empty once it is left: the cell opens empty to be filled in.
    else if (column.kind === 'title' || column.kind === 'minutes') open(at, { clear: true });
  };

  // ---- the cell menu, the clipboard and the row actions (M1 to M7, R1) ------------------------------
  const titleCol = table.findIndex((column) => column.kind === 'title');
  /** The row a new or moved one goes under, `at` being its place among the rows (deleted ones included). */
  const rowBefore = (at: number) => rows[at - 1]?.id ?? null;
  /** The next row up or down that stays: a move passes over the deleted ones. */
  const liveBeside = (at: number, by: -1 | 1) => {
    for (let i = at + by; i >= 0 && i < rows.length; i += by) if (!isDeleted(rows[i])) return i;
    return -1;
  };
  /** A new row of the draft. An inserted one opens its title. */
  const addRow = (after: number | null, openTitle: boolean) => {
    const id = draft?.add(after) ?? null;
    if (id !== null && openTitle) setLanding({ id, col: titleCol, open: true });
  };
  /** A new heading above `before` (null: at the end), its title open to be named. */
  const addSection = (before: number | null) => {
    const id = draft?.addSection(before) ?? null;
    if (id !== null) setLanding({ id, col: titleCol, open: true });
  };
  const moveDraftRow = (id: number, after: number | null, col: number) => {
    draft?.move(id, after);
    setLanding({ id, col });
  };

  // An inserted, moved or remaining row is selected (an inserted one opens its title) once the table shows it.
  useEffect(() => {
    if (!landing) return;
    const row = rows.findIndex((activity) => activity.id === landing.id);
    if (row < 0) return;
    setLanding(null);
    if (landing.open) open({ row, col: landing.col });
    else select({ row, col: landing.col });
    // The cell lands when its row is there; the functions are the latest render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing, rows]);

  /**
   * Right-click, a held finger or Shift+F10 on a closed cell (M1): it is selected and its menu opens. On a cell of
   * the block the menu is the block's, and the block stays.
   */
  const openMenu = (at: At) => {
    const row = rows[at.row];
    if (locked || !row) return;
    if (cellBlock.rect && holdsCell(cellBlock.rect, at)) {
      seal();
      setMenu({ id: row.id, col: at.col, block: true });
      return;
    }
    if (isDeleted(row) || heldByDuration()) return;
    select(at);
    // What the menu formats is one step for Undo, whatever was done to the cell before.
    seal();
    setMenu({ id: row.id, col: at.col });
  };
  const openMenuRef = useRef(openMenu);
  openMenuRef.current = openMenu;
  const closeMenu = (refocus: boolean) => {
    setMenu(null);
    seal();
    // The block's menu can be far from the cell the block starts from: the table stays where it is.
    if (refocus && selAt) focusCell(selAt, menu?.block ? { preventScroll: true } : undefined);
  };
  const longPress = useLongPress((target) => {
    const at = parseCell(target);
    if (at) openMenuRef.current(at);
  });

  // ---- the block of cells (issue 671 A, B, E and I) -----------------------------------------
  const oneCell = (at: At) => rectBetween(at, at);
  /** Makes the block from the selected cell to `to` and brings that end into view. */
  const growTo = (to: At) => {
    if (!selAt) return;
    cellBlock.span(cellKeyAt(selAt, rows, table), to);
    const el = cells.current.get(cellId(to.row, to.col));
    if (el) reveal(el);
  };
  const selectAll = () => {
    const first = { row: 0, col: 0 };
    const last = { row: rows.length - 1, col: table.length - 1 };
    // The whole table is taken where it is scrolled: the first cell's own scroll would leave it.
    if (selKey !== cellId(first.row, first.col)) stays.current = cellId(first.row, first.col);
    select(first, { preventScroll: true });
    cellBlock.span(cellKeyAt(first, rows, table), last);
  };

  const blockDrag = useBlockDrag({ wrapRef, tableRef, pinnedWidth: stickyWidth, bottomEdge: roomEdge });
  const dragging = (on: boolean) => frameRef.current?.toggleAttribute('data-block-drag', on);
  /** Selects the end a drag starts from without moving the table under the pointer. */
  const anchorAt = (at: At) => {
    if (selKey !== cellId(at.row, at.col)) stays.current = cellId(at.row, at.col);
    select(at, { preventScroll: true });
  };

  /** A mouse press on a cell: Shift+click makes the block, and a drag across cells draws one. */
  const startBlock = (at: At, event: ReactMouseEvent) => {
    swallowClick.current = false;
    if (event.button !== 0 || (editing && isHere(at.row, at.col)) || (event.target as Element).closest?.('button, a')) return;
    if (event.shiftKey && selAt && !editing) {
      // No text is selected and the focus stays on the cell the block starts from.
      event.preventDefault();
      swallowClick.current = true;
      growTo(at);
      focusCell(selAt, { preventScroll: true });
      return;
    }
    let drawn = false;
    // By activity and column from the start: a reload under the drag can move the rows.
    const from = cellKeyAt(at, rows, table);
    blockDrag({
      x: event.clientX,
      y: event.clientY,
      onCell: (to) => {
        if (!drawn && to.row === at.row && to.col === at.col) return;
        if (!drawn) {
          drawn = true;
          anchorAt(at);
          dragging(true);
          window.getSelection()?.removeAllRanges();
        }
        cellBlock.span(from, to);
      },
      onEnd: () => {
        if (!drawn) return;
        dragging(false);
        // Released over the cell it started on, the browser would click it and end the block.
        swallowClick.current = true;
        window.setTimeout(() => (swallowClick.current = false), 0);
      },
    });
  };

  /** A finger on a dot: the opposite corner stays, and the block follows the finger. */
  const grabDot = (rect: BlockRect, end: BlockEnd, corner: { x: number; y: number }, event: ReactPointerEvent) => {
    const fixed = end === 'end' ? { row: rect.r0, col: rect.c0 } : { row: rect.r1, col: rect.c1 };
    const moving = end === 'end' ? { row: rect.r1, col: rect.c1 } : { row: rect.r0, col: rect.c0 };
    anchorAt(fixed);
    const from = cellKeyAt(fixed, rows, table);
    cellBlock.span(from, moving);
    // Just inside the block from its corner, so that nothing changes before the finger moves.
    const into = end === 'end' ? -4 : 4;
    blockDrag({
      x: event.clientX,
      y: event.clientY,
      pointer: { id: event.pointerId },
      offset: { x: corner.x + into - event.clientX, y: corner.y + into - event.clientY },
      onCell: (to) => cellBlock.span(from, to),
    });
  };

  // ---- what changes a block (issue 671 B, C and J): each is one step of the draft ------------------
  const blockSource: BlockSource = { rows, table, valueOf, leftAlone: (at) => isDeleted(rows[at.row]) || shut(at) };
  /** The draft, while the cells may be changed: never while a Save is on its way or a kept draft waits. */
  const changing = () => (draftRef.current && !draftRef.current.locked ? draftRef.current : undefined);
  const emptyBlock = (rect: BlockRect) => {
    const now = changing();
    if (!now) return;
    const { writes, names } = clearBlock(rect, blockSource);
    if (writes.length > 0) now.setCells(writes);
    setNotice(null);
    if (names > 0) say(namesStay(names));
  };
  const formatBlock = (rect: BlockRect, calls: readonly FormatCall[]) => {
    const now = changing();
    if (!now) return;
    const writes = formatCells(textCells(rect, blockSource), calls);
    if (writes.length > 0) now.setCells(writes);
    setNotice(null);
  };

  /** Copy keeps the cells (the system clipboard gets text and a table); cut empties them as Clear and Delete do. */
  const copyAt = (at: At, cut: boolean) => {
    // A set time is no duration to paste on another row.
    if (!cellBlock.rect && (isSetTime(at) || !rows[at.row])) return;
    const rect = cellBlock.rect ?? oneCell(at);
    const block = takeBlock(rect, { rows, columns: table, value: valueOf, songs, readOnly });
    const data = clipData(block);
    keepCopy(block, data.text);
    setCopied(cut ? null : { anchor: cellKeyAt({ row: rect.r0, col: rect.c0 }, rows, table), corner: cellKeyAt({ row: rect.r1, col: rect.c1 }, rows, table) });
    setNotice(null);
    writeClipboard(data);
    if (!cut) return;
    if (cellBlock.rect) emptyBlock(rect);
    // A name is copied and stays: only Delete opens one Activity cell to be typed again.
    else if (table[at.col].kind !== 'title') clear(at);
    else if (!rows[at.row].section) say(namesStay(1));
  };

  /**
   * The block a paste by column name has just selected, where it starts left of the column pasted from: this service
   * has its columns in another order. The same content pasted on that block again is that paste again, not a paste
   * started in another column.
   */
  const repeatable = useRef<PasteAsk['held']>(null);
  /** A block as it stands: its service and columns, its first cell and far corner, and its height. */
  const blockSign = (first: CellRef, corner: CellRef, height: number) =>
    JSON.stringify([plan.channelId, table.map((column) => column.key), first.id, first.col, corner.id, corner.col, height]);
  const standing =
    selAt && cellBlock.rect && cellBlock.corner
      ? blockSign({ id: rows[selAt.row].id, col: selAt.col }, { id: rows[cellBlock.corner.row].id, col: cellBlock.corner.col }, cellBlock.rect.r1 - cellBlock.rect.r0)
      : null;
  // Any other selection, service or column order forgets it, also for someone who then comes back.
  useEffect(() => {
    if (repeatable.current && repeatable.current.block !== standing) repeatable.current = null;
  });

  /**
   * Words from another app go into the one cell, as one step for Undo; what does not fit says why on it. With
   * `take`, the selection goes to that cell once they are in.
   */
  const pasteWords = (at: At, activity: PlanActivity, words: string, take: boolean) => {
    const result = pasteInto(table[at.col], words);
    if ('problem' in result) {
      setNotice({ id: activity.id, col: at.col, text: result.problem });
      return;
    }
    setNotice(null);
    setValues(activity, result.writes);
    setCopied(null);
    if (take) anchorAt(at);
    else cellBlock.end();
  };

  /**
   * A paste from its start on (issue 671 D), as one step of the draft. The pasted area becomes the block, the
   * copied mark goes, and a note says what was left out.
   */
  const applyPaste = ({ start, stood, held }: PasteAsk, source: PasteSource | null) => {
    const now = changing();
    const row = rows.findIndex((activity) => activity.id === start.id);
    if (!now || row < 0) return;
    repeatable.current = null;
    if (!source) {
      setNotice({ ...stood, text: NOTHING_TO_PASTE });
      return;
    }
    const activity = rows[row];
    const content = 'block' in source ? blockContent(source.block) : null;
    const at = { row, col: held && held.content === content ? held.from : start.col };
    const { kind } = table[at.col];
    // One cell's worth pasted on a heading's cell that cannot take it says why on the cell; a block counts it.
    const hint = !activity.section ? null : kind === 'minutes' ? SET_TIME_HINT : kind !== 'title' && now.newHeading(activity.id) ? UNSAVED_HEADING_HINT : null;
    if (hint && ('text' in source || (source.block.rows.length === 1 && source.block.columns.length === 1))) {
      setNotice({ ...start, text: hint });
      return;
    }
    // Someone who has moved on while the clipboard was read stays where they are.
    const stayed = !editing && selAt !== null && rows[selAt.row]?.id === stood.id && selAt.col === stood.col;
    if ('text' in source) {
      pasteWords(at, activity, source.text, stayed && (start.id !== stood.id || start.col !== stood.col));
      return;
    }
    const pasted = planPaste(source.block, {
      rows,
      table,
      at,
      value: valueOf,
      deleted: isDeleted,
      unsaved: (heading) => now.newHeading(heading.id),
      songKeys: Boolean(plan.songKeysEnabled),
      holdsKey: (activity) => Boolean(activity.songKeys) || now.holdsKey(activity.id),
    });
    for (const song of pasted.songs) now.onSongPasted({ ...song, id: String(song.id) });
    if (pasted.writes.length > 0) now.setCells(pasted.writes);
    setNotice(null);
    setCopied(null);
    if (stayed) {
      const { r1, c0, c1 } = pasted.area;
      // A column can sit left of the start in this service: the block then starts from there.
      const first = { row, col: c0 };
      anchorAt(first);
      cellBlock.span(cellKeyAt(first, rows, table), { row: r1, col: c1 });
      if (content !== null && c0 < at.col) {
        repeatable.current = { block: blockSign({ id: start.id, col: c0 }, { id: rows[r1].id, col: c1 }, r1 - row), content, from: at.col };
      }
    }
    const said = pasteNote(pasted.leftOut);
    if (said) say(said);
  };
  const applyPasteRef = useRef(applyPaste);
  applyPasteRef.current = applyPaste;

  /** The wait of a paste key for the browser's own paste event, and which key that is: the event ends both. */
  const keyPaste = useRef<number | undefined>(undefined);
  const keyAsked = useRef(0);
  /**
   * Where a paste asked for now goes. It starts at the selected cell, and on a block at its top left one, whichever
   * corner the block was made from and whichever cell its menu was opened on. Taken when asked: the person may move
   * on, and the block end, before the paste is made.
   */
  const askPaste = (at: At): PasteAsk | null => {
    const { rect } = cellBlock;
    const first = rect ? { row: rect.r0, col: rect.c0 } : at;
    const stood = rect && selAt ? selAt : at;
    if (!rows[first.row] || !rows[stood.row]) return null;
    const ref = (cell: At) => ({ id: rows[cell.row].id, col: cell.col });
    return { start: ref(first), stood: ref(stood), held: repeatable.current?.block === standing ? repeatable.current : null };
  };
  /**
   * Pastes what a paste event carried; without one, what the browser lets be read, else the last copy here. A read
   * a key `asked` for is dropped once its paste event has come.
   */
  const pasteAt = async (ask: PasteAsk | null, carried?: ClipForms, asked?: number) => {
    if (!ask || readOnly) return;
    const clip = carried ?? (await readClipboard());
    if (asked !== undefined && asked !== keyAsked.current) return;
    // Read at the time: the rows can have changed while the clipboard was read.
    applyPasteRef.current(ask, pasteSource(clip));
  };
  const pasteRef = useRef({ ask: askPaste, paste: pasteAt });
  pasteRef.current = { ask: askPaste, paste: pasteAt };
  // The browser's paste event carries both forms without asking for a permission.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const el = document.activeElement;
      // Only on a selected cell: an open cell, a search box and the rest of the page paste as they do.
      if (!el?.hasAttribute('data-cell') || !tableRef.current?.contains(el) || !event.clipboardData) return;
      const at = parseCell(el);
      if (!at) return;
      window.clearTimeout(keyPaste.current);
      keyAsked.current += 1;
      event.preventDefault();
      const { clipboardData } = event;
      const { ask, paste } = pasteRef.current;
      void paste(ask(at), {
        html: clipboardData.getData('text/html'),
        text: clipboardData.getData('text/plain'),
        ...(clipboardData.types?.includes('Files') ? { other: true as const } : {}),
      });
    };
    document.addEventListener('paste', onPaste, true);
    return () => {
      window.clearTimeout(keyPaste.current);
      document.removeEventListener('paste', onPaste, true);
    };
  }, []);

  const runClip = (action: ClipAction, at: At) => {
    // Someone who may only read copies and no more. A block does nothing while the table is locked.
    if ((action !== 'copy' && readOnly) || (cellBlock.rect && draftRef.current?.locked)) return;
    if (action === 'paste') void pasteAt(askPaste(at));
    else copyAt(at, action === 'cut');
  };

  const menuRow = menu ? rows.findIndex((activity) => activity.id === menu.id) : -1;
  const menuAt: At | null = menu && menuRow >= 0 ? { row: menuRow, col: menu.col } : null;
  /** The cells the block's menu is about. */
  const menuRect = menuAt ? (cellBlock.rect ?? oneCell(menuAt)) : null;

  const openSongFor = (activity: PlanActivity, rowIndex: number) => {
    if (readOnly || locked || isDeleted(activity) || heldByDuration()) return;
    select({ row: rowIndex, col: titleCol });
    if (onSong) onSong(activity);
    else setSongFor(activity.id);
  };

  /** The small button beside a song (issue 251). An open cell closes, its text kept, and the details take its history step over. */
  const openDetails = (song: SongRef, button?: HTMLElement) => {
    // The click that ends a held finger is no press on the button: the cell's menu is open.
    if (!openSongDetails || longPress.swallow() || heldByDuration()) return;
    // Safari gives a pressed button no focus: the details give it back to what had it.
    button?.focus({ preventScroll: true });
    giveCellStep();
    close(false);
    openSongDetails(song);
  };

  /** An activity with no song gets the Add song line (issue 251): not a heading, not a deleted row, not for a viewer. */
  const songAddable = (activity: PlanActivity | undefined): activity is PlanActivity =>
    activity !== undefined &&
    !activity.section &&
    !readOnly &&
    !locked &&
    !isDeleted(activity) &&
    shownActivitySongs(songs?.[activity.id], activity.songItemId).length === 0;

  /** Keys on the Add song button: Tab and the arrows move the selection as from the cell, Shift+Tab goes back to it, typing starts the title. Enter and Space press it. */
  const onSongAddKey = (event: ReactKeyboardEvent, at: At) => {
    // Ctrl, Cmd and Alt belong to the browser, as they do on the cell.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const move = selectionMove(event);
    if (move && move !== 'Enter' && move !== 'ShiftEnter') {
      event.preventDefault();
      if (move === 'ShiftTab') focusCell(at);
      else go(at, move);
      return;
    }
    // Space presses the button, as on any button: only a character that is not Space starts the title.
    if (event.key === ' ') return;
    const text = typedCharacter({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, isComposing: event.nativeEvent.isComposing });
    if (text !== null) {
      event.preventDefault();
      activate(at, text);
    }
  };

  // ---- deleting rows (runsheet 756): the menu asks, and the answer is one step of the draft -------
  /** The rows of `ids` that can still be deleted, in table order. A new row a Save has made goes by its real id. */
  const askedRows = (ids: readonly number[]) => {
    const asked = new Set(ids.map((id) => draft?.resolve(id) ?? id));
    return rows.filter((row) => asked.has(row.id) && !isDeleted(row));
  };
  /** The rows the block's menu would delete: every row it touches that is not deleted yet. */
  const blockRows = menuRect ? rows.slice(menuRect.r0, menuRect.r1 + 1).filter((row) => !isDeleted(row)) : [];
  const askDelete = (targets: readonly PlanActivity[]) => {
    if (!menuAt) return;
    askedFrom.current = cells.current.get(cellId(menuAt.row, menuAt.col)) ?? null;
    closeMenu(false);
    setAsking({ ids: targets.map((row) => row.id), from: { id: rows[menuAt.row].id, col: menuAt.col } });
  };
  /** Deletes what is still there to delete of the rows asked about, and never another. */
  const deleteAsked = () => {
    if (!asking) return;
    setAsking(null);
    const now = changing();
    const targets = askedRows(asking.ids);
    if (!now || targets.length === 0) return;
    const gone = new Set(targets.map((row) => row.id));
    const stays = (row: PlanActivity) => !gone.has(row.id) && !isDeleted(row);
    /** A stored row is still in the table once deleted, struck through; a new one is not. */
    const shown = (row: PlanActivity) => row.id > 0 || !gone.has(row.id);
    const from = now.resolve(asking.from.id);
    // A row that stays next to the deleted ones, else the one the menu was on, else any row still shown.
    const next =
      rows.slice(rows.indexOf(targets[targets.length - 1]) + 1).find(stays) ??
      rows.slice(0, rows.indexOf(targets[0])).reverse().find(stays) ??
      rows.find((row) => row.id === from && shown(row)) ??
      rows.find(shown);
    askedFrom.current = null;
    cellBlock.end();
    now.removeMany([...gone]);
    if (next) setLanding({ id: next.id, col: asking.from.col });
    else wrapRef.current?.focus();
  };

  /** A row action from the menu. Delete asks first; an inserted row opens its title; a moved row stays selected. */
  const onRowAction = (action: RowAction) => {
    const activity = menuAt ? rows[menuAt.row] : undefined;
    if (!menuAt || !activity) return;
    if (action === 'delete') {
      askDelete([activity]);
      return;
    }
    if (action === 'clear') {
      const { kind } = table[menuAt.col];
      // A name or a duration is opened to be typed, which takes the focus itself.
      closeMenu(kind !== 'title' && kind !== 'minutes');
      clear(menuAt);
      // A step of its own: what is typed next is another.
      seal();
      return;
    }
    if (action === 'song') {
      closeMenu(false);
      openSongFor(activity, menuAt.row);
      return;
    }
    closeMenu(true);
    if (action === 'insert-above' || action === 'insert-below') {
      addRow(action === 'insert-above' ? rowBefore(menuAt.row) : activity.id, true);
    } else if (action === 'insert-section') {
      addSection(activity.id);
    } else if (action === 'convert' || action === 'timing') {
      setSheet({ id: activity.id, mode: action });
    } else if (action === 'to-activity') {
      draft?.toActivity(activity.id);
    } else {
      const beside = liveBeside(menuAt.row, action === 'move-up' ? -1 : 1);
      if (beside >= 0) moveDraftRow(activity.id, action === 'move-up' ? rowBefore(beside) : rows[beside].id, menuAt.col);
    }
  };

  const { drag, grip } = useRowDrag({
    rows: () => [...(tableRef.current?.querySelectorAll<HTMLElement>('tbody tr[data-row]') ?? [])],
    frame: () => wrapRef.current,
    onStart: (row) => select({ row, col: titleCol }),
    onDrop: (id, from, to) => moveDraftRow(id, to > from ? rows[to].id : rowBefore(to), titleCol),
  });

  /** Inside an open cell, and on a link, the browser's own menu stays (M1); on any other cell the cell menu opens. */
  const onCellContextMenu = (at: At) => (event: ReactMouseEvent) => {
    if ((editing && isHere(at.row, at.col)) || (event.target as Element).closest?.('a')) return;
    event.preventDefault();
    // A phone can ask before the grid's own half second is over: the lift is the end of a hold then too.
    longPress.take();
    // A held finger opened it already.
    if (menuAt && menuAt.row === at.row && menuAt.col === at.col) return;
    openMenu(at);
  };

  const goToTop = () => {
    const first = { row: 0, col: 0 };
    // Already there, no selection scroll follows.
    if (selKey !== cellId(first.row, first.col)) stays.current = cellId(first.row, first.col);
    select(first, { preventScroll: true });
    scrollWrapTo(0, true, 0);
  };

  /** The keys that make and end a block (HANDOFF 671 section 7). True when the key was one of them. */
  const onBlockKey = (event: ReactKeyboardEvent): boolean => {
    const mod = event.ctrlKey || event.metaKey;
    if (event.shiftKey && !event.altKey && event.key.startsWith('Arrow') && selAt) {
      growTo(grownCorner(cellBlock.corner ?? selAt, event.key, mod, { rows: rows.length, cols: table.length }));
    } else if (mod && !event.shiftKey && !event.altKey && shortcutLetter(event) === 'a') {
      selectAll();
    } else if (event.key === 'Escape' && (cellBlock.rect || cellBlock.copied)) {
      cellBlock.end();
      setCopied(null);
      event.stopPropagation();
    } else if (cellBlock.rect && (event.key === 'Delete' || event.key === 'Backspace')) {
      emptyBlock(cellBlock.rect);
    } else if (cellBlock.rect && mod && !event.shiftKey && !event.altKey && FORMAT_KEYS[shortcutLetter(event)]) {
      // A held key does not toggle back and forth.
      if (!event.repeat) formatBlock(cellBlock.rect, [[FORMAT_KEYS[shortcutLetter(event)]!, []]]);
    } else return false;
    event.preventDefault();
    return true;
  };

  /** Keys of a selected cell (A1, A2): the selection moves, F2 or typing opens, Delete clears. */
  const onGridKey = (event: ReactKeyboardEvent) => {
    const el = event.target as HTMLElement;
    if (!el.hasAttribute?.('data-cell')) return;
    const at = parseCell(el);
    if (!at || onBlockKey(event)) return;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      openMenu(at);
      return;
    }
    const clipKey = clipboardShortcut(event);
    if (clipKey === 'paste' && !readOnly) {
      window.clearTimeout(keyPaste.current);
      const asked = ++keyAsked.current;
      const wait = pasteKeyWait({ isTrusted: event.nativeEvent.isTrusted, metaKey: event.metaKey });
      // Taken at the press: where the key waits, the block can end and the rows move meanwhile.
      const ask = askPaste(at);
      if (wait === null) {
        event.preventDefault();
        void pasteAt(ask, undefined, asked);
      }
      // Not prevented, so that the browser's own paste event follows. Where none comes, the clipboard is read.
      else keyPaste.current = window.setTimeout(() => void pasteRef.current.paste(ask, undefined, asked), wait);
      return;
    }
    if (clipKey) {
      event.preventDefault();
      // A held cut would copy the cells it has just emptied over what it cut.
      if (clipKey !== 'cut' || !event.repeat) runClip(clipKey, at);
      return;
    }
    // Issue 520 (S2): Ctrl or Cmd+Home is the very top, header included, and the first cell. An open cell keeps the key.
    if (event.key === 'Home' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      goToTop();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Any other key that does something ends the block and acts on its first cell (D14).
    if (selectionMove(event) || event.key === 'F2' || typedCharacter(event)) cellBlock.end();
    // Someone who may only read moves the selection with the arrows; Tab leaves the table and nothing opens.
    if (readOnly) {
      // Taken although nothing happens: WebKit goes back a page on a Backspace that nothing takes.
      if (event.key === 'Delete' || event.key === 'Backspace') event.preventDefault();
      const to = event.key.startsWith('Arrow') ? selectionMove(event) : null;
      if (!to) return;
      event.preventDefault();
      go(at, to);
      return;
    }
    // Enter opens Section timing from a heading's Duration; on every other cell it moves down.
    if (event.key === 'Enter' && !event.shiftKey && sectionsOn && isSetTime(at) && !isDeleted(rows[at.row])) {
      event.preventDefault();
      openTiming(at);
      return;
    }
    const addButton = el.querySelector<HTMLElement>('.v3-bk-song-add');
    // Tab goes to Add song when it is laid out: the prep pencil comes before the title, so the browser would stop there first.
    if (addButton && event.key === 'Tab' && !event.shiftKey && at.col === titleCol && !offline && songAddable(rows[at.row]) && addButton.getClientRects().length > 0) {
      event.preventDefault();
      addButton.focus();
      return;
    }
    const move = selectionMove(event);
    if (move) {
      // Tab at the first or last cell leaves the grid; the other keys stay in it.
      if (go(at, move) || (move !== 'Tab' && move !== 'ShiftTab')) event.preventDefault();
      return;
    }
    if (event.key === 'F2') {
      event.preventDefault();
      activate(at);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      clear(at);
    } else {
      const text = typedCharacter({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, isComposing: event.nativeEvent.isComposing });
      if (text === null) return;
      event.preventDefault();
      activate(at, text);
    }
  };

  /** Keys of an open title or Duration: Enter commits and goes down, Tab goes right, Escape closes (A3, A5). */
  const onFieldKey = (event: ReactKeyboardEvent, at: At) => {
    if (event.nativeEvent.isComposing || event.keyCode === COMPOSING_KEY_CODE) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      // A closed box can still hold the focus: its cell's mark is no longer about anything.
      if (editing) dropTyped.current?.();
      close(true);
      return;
    }
    // Enter never adds a line to a title or a number, even on the last row.
    if (event.key === 'Enter') event.preventDefault();
    const key: CellMove | null = event.key === 'Tab' ? (event.shiftKey ? 'ShiftTab' : 'Tab') : event.key === 'Enter' && !event.shiftKey ? 'Enter' : null;
    if (!key) return;
    if (go(at, key)) event.preventDefault();
    else if (key === 'Enter' && !heldByDuration()) close(true);
  };

  /** Keys of an open text cell. Shift+Enter adds a line and Enter inside a list adds an item. */
  const onRichKey = (event: KeyboardEvent, editor: Editor, at: At): boolean => {
    if (event.isComposing || event.keyCode === COMPOSING_KEY_CODE) return false;
    if (event.key === 'Escape') {
      dropTyped.current?.();
      close(true);
      return true;
    }
    if (event.key === 'Tab') return go(at, event.shiftKey ? 'ShiftTab' : 'Tab');
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
    // On a touch keyboard Return adds a line and the cell bar moves between cells (R3). With a
    // hardware keyboard Enter moves down; inside a list it continues the list.
    if (plainEnter && !touch && !editor.isActive('listItem')) {
      if (!go(at, 'Enter')) close(true);
      return true;
    }
    // A line break is no input event, so the table's input handler does not see it: keep the caret's line in view here.
    if (event.key === 'Enter') window.requestAnimationFrame?.(keepCaretInView);
    return false;
  };

  /**
   * A text cell is open before its editor holds the focus: WebKit focuses it, then loses that focus as the editor
   * is put in place. Until a key comes from the editor, keys meant for it can reach the page, the cell or the box
   * just left. Escape, Tab, Shift+Tab and Enter do there what they do in the editor. Typing and new lines wait for
   * its next focus, so Escape drops them. The keys that clear or move a selected cell do nothing.
   */
  const onArrivingKey = (event: KeyboardEvent) => {
    if (!arriving.current || !editing || !selAt || selColumn?.kind !== 'rich') return;
    const target = event.target as HTMLElement;
    // A key from the editor: its focus holds. What was typed on the way goes in first, and the key is its own.
    if (target.matches?.('.ProseMirror')) {
      arriving.current = false;
      putTyped();
      return;
    }
    // Else only where the focus is left on the way: the link field, the bar, a picker or a dialog keep their keys.
    const left = target === document.body || target === cells.current.get(cellId(selAt.row, selAt.col)) || target.matches?.('[data-bk-field][readonly]');
    if (!left) return;
    if (event.isComposing || event.keyCode === COMPOSING_KEY_CODE || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      dropTyped.current?.();
      close(true);
    } else if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !touch)) {
      // What was typed on the way stays in the cell being left.
      putTyped();
      const move: CellMove = event.key === 'Enter' ? 'Enter' : event.shiftKey ? 'ShiftTab' : 'Tab';
      if (!go(selAt, move)) {
        if (move !== 'Enter') return;
        close(true);
      }
    } else if (event.key === 'Backspace') {
      typed.current = typed.current?.slice(0, -1) || null;
    } else if (event.key !== 'Delete' && !event.key.startsWith('Arrow')) {
      const text = event.key === 'Enter' ? '\n' : typedCharacter(event);
      if (text === null) return;
      typed.current = pendingText(typed.current, text, true);
    }
    event.preventDefault();
    event.stopPropagation();
  };
  const arrivingKeyRef = useRef(onArrivingKey);
  arrivingKeyRef.current = onArrivingKey;
  // Before every other key handler of the page, and there from the start: the keys can come at once.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => arrivingKeyRef.current(event);
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const onBarMove = (move: CellBarMove) => {
    if (heldByDuration()) return;
    if (move === 'done') {
      close(false);
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    if (!selAt) return;
    // The bar moves between cells that take the keyboard: People is passed over.
    const key: CellMove = move === 'prev' ? 'ShiftTab' : move === 'next' ? 'Tab' : 'Enter';
    let from = selAt;
    for (;;) {
      const target = moveCell(from, key, { rows: rows.length, cols: table.length });
      if (!target) return;
      // A deleted row is passed over too.
      if (takesTyping(table[target.col]) && opens(target)) {
        open(target);
        return;
      }
      from = target;
    }
  };

  /** A click or tap selects; a second one, or one while another cell is open, opens it (A1, A3). */
  const onCellClick = (at: At) => (event: ReactMouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (longPress.swallow()) return;
    if (readOnly) return select(at);
    if ((editing && isHere(at.row, at.col)) || heldByDuration()) return;
    const key = cellId(at.row, at.col);
    const time = Date.now();
    const again = lastTap.current.key === key && time - lastTap.current.time < DOUBLE_TAP_MS;
    lastTap.current = again ? { key: '', time: 0 } : { key, time };
    if (shut(at)) {
      select(at);
      // A second tap or click opens Section timing; another cell being open is no second one.
      if (again || event.detail >= 2) openTiming(at);
    } else if ((editing || again || event.detail >= 2) && !isDeleted(rows[at.row])) open(at);
    else select(at);
  };

  const onCellDoubleClick = (at: At) => (event: ReactMouseEvent) => {
    if (!readOnly && !event.shiftKey && !(editing && isHere(at.row, at.col))) activate(at);
  };

  /** A press on another cell keeps focus in an open Duration that cannot be left; else it may start a block. */
  const onCellMouseDown = (at: At) => (event: ReactMouseEvent) => {
    // The end of a held finger is no press: it takes no focus, or the menu it opened would close.
    // A press that asks for the block's menu (the other button, Ctrl on a Mac) takes none either: the block would go
    // with the cell it starts from.
    const asks = event.button !== 0 || event.ctrlKey;
    if (longPress.swallow() || (asks && cellBlock.rect && holdsCell(cellBlock.rect, at)) || (!isHere(at.row, at.col) && heldByDuration())) event.preventDefault();
    else startBlock(at, event);
  };

  /**
   * Focus put on a closed cell's own box (by assistive technology, or a script) opens the cell: that box is the
   * cell's text. A pointer never gets there: it selects the cell.
   */
  const onBoxFocus = (at: At) => () => {
    if (!opening.current && !(editing && isHere(at.row, at.col))) open(at);
  };

  /** Focus reaching a cell some other way (Tab into the grid) selects it. */
  const onCellFocus = (at: At) => (event: ReactFocusEvent) => {
    const target = event.target as Element;
    // The open text cell's editor has focus, which may not hold yet: what was typed on the way to it goes in.
    if (target.matches('.ProseMirror')) putTyped();
    // Focus put on the open cell around its editor (a press below the text) is the person's own: the grid's keys again.
    else if (arriving.current && editing && isHere(at.row, at.col) && target === event.currentTarget) {
      arriving.current = false;
      putTyped();
    }
    const row = rows[at.row];
    if (editing || !row || event.target !== event.currentTarget) return;
    // Focus a held finger puts on a cell of the block moves no selection, and neither does focus a closing question
    // hands back to it: the block goes with the cell it starts from.
    if ((longPress.holds() || askedFrom.current === event.currentTarget) && cellBlock.rect && holdsCell(cellBlock.rect, at)) return;
    setSel((prev) => (prev && prev.id === row.id && prev.col === at.col ? prev : { id: row.id, col: at.col }));
  };

  /** Focus leaving the grid closes the open cell; focus in the shared formatting bar or its pickers keeps it open. */
  const onGridBlur = (event: ReactFocusEvent) => {
    if (!editing || moving.current) return;
    const to = event.relatedTarget as Element | null;
    if (to && (tableRef.current?.contains(to) || to.closest?.('[' + SHARED_BAR_ATTR + '], [' + PEOPLE_PICKER_ATTR + '], [' + SONG_PICKER_ATTR + ']'))) return;
    // Another window or tab taking focus is not leaving the cell: the browser gives focus back with the window.
    if (!to && !document.hasFocus()) return;
    close(false);
  };

  const registerCell = (row: number, col: number) => (el: HTMLElement | null) => {
    if (el) cells.current.set(cellId(row, col), el);
    else cells.current.delete(cellId(row, col));
  };
  const registerField = (row: number, col: number) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (el) {
      // The table takes Undo and Redo keys from its own cell fields only (isTableTarget).
      el.setAttribute('data-bk-field', '');
      fields.current.set(cellId(row, col), el);
    } else fields.current.delete(cellId(row, col));
  };
  const registerHead = (key: string) => (el: HTMLTableCellElement | null) => {
    if (el) heads.current.set(key, el);
    else heads.current.delete(key);
  };

  const copiedRect = cellBlock.copiedRect;
  const copiedOne = copiedRect && isOneCell(copiedRect) ? findCell(cellBlock.copied!.anchor, rows, table) : null;
  const copiedMany = copiedRect && !isOneCell(copiedRect) ? copiedRect : null;

  /** What every selectable cell carries: one tab stop on the selected cell, its state, its gestures. */
  const cellProps = (at: At) => ({
    ref: registerCell(at.row, at.col),
    'data-cell': cellId(at.row, at.col),
    tabIndex: isHere(at.row, at.col) || (!selAt && at.row === 0 && at.col === 0) ? 0 : -1,
    'data-selected': isHere(at.row, at.col) ? '' : undefined,
    'data-editing': isHere(at.row, at.col) && editing ? '' : undefined,
    // One copied cell keeps its dashed outline; a block, copied or selected, is drawn by its edges.
    'data-copied': copiedOne && copiedOne.row === at.row && copiedOne.col === at.col ? '' : undefined,
    'data-cp': copiedMany ? edgesOf(copiedMany, at.row, at.col) : undefined,
    'data-rg': edgesOf(cellBlock.rect, at.row, at.col),
    'aria-keyshortcuts': 'Shift+F10',
    onContextMenu: onCellContextMenu(at),
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (!(editing && isHere(at.row, at.col))) longPress.start(event);
    },
    onPointerMove: longPress.move,
    onPointerUp: longPress.cancel,
    onPointerCancel: longPress.cancel,
    onMouseDown: onCellMouseDown(at),
    onClick: onCellClick(at),
    onDoubleClick: onCellDoubleClick(at),
    onFocus: onCellFocus(at),
  });

  /** What the corner dots stand on: the block, else the selected cell. */
  const handleRect = cellBlock.rect ?? (selAt ? oneCell(selAt) : null);
  /** Where the picker, the menus, the note and Delete's question are drawn: inside the app's own styles, outside the table. */
  const host = peopleOpen || songOpen || menu || sheet || asking || blockNote ? (frameRef.current?.closest<HTMLElement>('.v3') ?? document.body) : null;
  /** The block the note stands at, else the selected cell. */
  const noteRect = cellBlock.rect ?? (selAt ? oneCell(selAt) : null);
  const peopleHost = peopleOpen ? host : null;
  const songRowIndex = songFor === null ? -1 : rows.findIndex((row) => row.id === songFor);
  const songActivity = songRowIndex >= 0 ? rows[songRowIndex] : undefined;
  const askedAbout = asking ? askedRows(asking.ids) : [];
  /** Rows can be added, moved and deleted. */
  const rowsReady = !readOnly && !locked;
  const plannedEnd = draft ? draft.plannedEndMinutes : walkRows(rows, plan.serviceStartMinutes).plannedEndMinutes;
  /** Activities only: a heading is not one (DESIGN.md A1). */
  const count = rows.filter((row) => !row.section && !isDeleted(row)).length;
  const headings = useMemo(
    () => tableHeadings(rows, (row) => Boolean(draft?.rowMarks.get(row.id)?.deleted), plan.serviceStartMinutes + shift),
    [rows, draft?.rowMarks, plan.serviceStartMinutes, shift],
  );

  // ---- the draft's marks (runsheet 542) -------------------------------------------------------------
  /** The strongest mark of a cell's fields: to review, then not saved, then changed. */
  const draftMarkOf = (activity: PlanActivity, keys: readonly string[]): { mark: DraftCellMark; key: string } | null => {
    for (const mark of ['review', 'notSaved', 'changed'] as const) {
      const key = keys.find((one) => draft?.cellMarks.get(fieldKey(activity.id, one)) === mark);
      if (key !== undefined) return { mark, key };
    }
    return null;
  };
  const draftClass = (marked: { mark: DraftCellMark } | null) => marked && CELL_MARK_CLASS[marked.mark === 'notSaved' ? 'bad' : marked.mark];
  const draftNote = (activity: PlanActivity, marked: { mark: DraftCellMark; key: string } | null) => {
    if (!marked) return null;
    if (marked.mark !== 'review') return <CellNote mark={marked.mark === 'notSaved' ? 'bad' : 'changed'} />;
    const theirs = draft?.theirs(activity.id, marked.key);
    return theirs ? <CellNote mark="review" name={theirs.name} value={theirs.value} /> : null;
  };
  /** The Activity cell also speaks for the row: not saved, or asked about, where no one cell is. */
  const titleDraftMark = (activity: PlanActivity): { mark: DraftCellMark; key: string } | null => {
    const own = draftMarkOf(activity, [TITLE_FIELD_KEY, SONG_FIELD_KEY]);
    const row = draft?.rowMarks.get(activity.id);
    if (row?.notSaved) return { mark: 'notSaved', key: TITLE_FIELD_KEY };
    const everyKey = [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, SECTION_FIELD_KEY, ...plan.columns.map((column) => column.key)];
    if (row?.review && !draftMarkOf(activity, everyKey.filter((key) => draft?.cellMarks.get(fieldKey(activity.id, key)) === 'review'))) {
      return { mark: 'review', key: TITLE_FIELD_KEY };
    }
    return own;
  };
  const rowTag = (activity: PlanActivity) => {
    const row = draft?.rowMarks.get(activity.id);
    if (!row || !draft) return null;
    const tag = row.deleted ? (
      <RowTag
        kind="deleted"
        onRestore={() => {
          if (locked) return;
          // The open cell is left first: Escape in it must not take the Restore back.
          close(false);
          draft.restore(activity.id);
        }}
      />
    ) : row.isNew ? (
      <RowTag kind="new" />
    ) : row.moved ? (
      <RowTag kind="moved" direction={row.moved < 0 ? 'up' : 'down'} places={Math.abs(row.moved)} />
    ) : null;
    // A press on the tag is its own: it neither selects nor opens the cell under it.
    const own = (event: { stopPropagation: () => void }) => event.stopPropagation();
    return tag ? (
      <span onPointerDown={own} onClick={own} onDoubleClick={own}>
        {tag}
      </span>
    ) : null;
  };

  // Save stopped at a cell that cannot be stored: it opens with its words.
  const goToInvalid = useRef<() => void>(() => undefined);
  goToInvalid.current = () => {
    const target = draft?.invalid;
    if (!target) return;
    const row = rows.findIndex((activity) => activity.id === target.id);
    const col = table.findIndex((column) => (target.field === DURATION_FIELD_KEY ? column.kind === 'minutes' : column.kind === 'title'));
    if (row >= 0 && col >= 0 && open({ row, col })) setProblem(target.message);
  };
  const invalidPress = draft?.invalid?.press;
  const invalidSeen = useRef(invalidPress);
  useEffect(() => {
    if (invalidPress === undefined || invalidPress === invalidSeen.current) return;
    invalidSeen.current = invalidPress;
    // After a closing dialog has handed focus back.
    const timer = window.setTimeout(() => goToInvalid.current(), CARET_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [invalidPress]);

  // From 900 the bar sits on top of the pinned foot, so with a draft the foot stands below the scroller.
  const { narrow } = useViewportFlags();
  const footBelow = Boolean(draft) && narrow === false;
  const selMark = draft && selColumn && selActivity ? draft.cellMarks.get(fieldKey(selActivity.id, selColumn.key)) : undefined;
  // With the Save bar in view, it says itself that a Save failed or cannot be sent.
  const saveBarAway = useKeyboardOpen();
  const selDraft = draftCellLabel(selMark, saveBarAway ? draft?.bar.state?.kind : undefined);

  const header = (column: TableColumn) => {
    const emphasis = teamEmphasis(column, view);
    const sticky = column.kind === 'title';
    // Editors see no label (W1: 44px header); view-only people are told.
    const note = readOnly && column.kind === 'people' ? 'View only' : null;
    return (
      <th
        key={column.key}
        ref={registerHead(column.key)}
        scope="col"
        data-key={column.key}
        className={cx(
          sticky && 'v3-bk-sticky v3-bk-title',
          emphasis === 'hit' && 'v3-bk-hit',
          emphasis === 'dim' && 'v3-bk-dim',
          (editing || drag) && selColumn?.key === column.key && 'v3-bk-colf',
        )}
      >
        {column.label}
        {sticky ? <PinToggle store={zoomStore} /> : null}
        {note ? (
          <>
            {' '}
            <span className="v3-bk-hn">{note}</span>
          </>
        ) : null}
        {emphasis === 'hit' ? <VisuallyHidden>, selected team</VisuallyHidden> : null}
      </th>
    );
  };

  const renderCell = (activity: PlanActivity, rowIndex: number, column: TableColumn, colIndex: number) => {
    const name = activity.titleText || 'Untitled activity';
    const emphasis = teamEmphasis(column, view);
    const tone = cx(emphasis === 'hit' && 'v3-bk-hit', emphasis === 'dim' && 'v3-bk-dim');
    const at = { row: rowIndex, col: colIndex };
    const open = isHere(rowIndex, colIndex) && editing;
    // Why a paste did not go in, on the selected cell (M5).
    const said =
      notice && !open && notice.id === activity.id && notice.col === colIndex ? (
        <span className="v3-bk-problem" role="alert">
          {notice.text}
        </span>
      ) : null;

    // Issue 322: the start time shows, muted and not editable, above the activity name.
    // A heading takes no time and shows no start.
    const firstTimedId = rows.find((item) => !item.section)?.id;
    const isFirstTimed = activity.id === firstTimedId;
    const startClock = formatClock(activity.plannedStartMinutes + shift);
    const startLine = activity.section ? null : isFirstTimed && prepEdit && !readOnly ? (
      <span className="tc-act-time tc-act-time-edit" data-start={activity.id}>
        <button
          type="button"
          className="v3-prep-pencil-tbl"
          aria-haspopup="dialog"
          aria-label={prepEdit.label}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.stopPropagation();
              event.nativeEvent.stopPropagation();
            }
          }}
          onClick={(event) => {
            event.stopPropagation();
            prepEdit.onPress();
          }}
        >
          <span>{startClock}</span>
          {prepDay ? <span className="v3-prep-day-tag">{prepDay}</span> : null}
          <PencilSquareIcon aria-hidden="true" className="v3-ic-s" />
        </button>
      </span>
    ) : (
      <span className="tc-act-time" data-start={activity.id}>
        {startClock}
        {isFirstTimed && prepDay ? <span className="v3-prep-day-tag">{prepDay}</span> : null}
      </span>
    );

    if (column.kind === 'people') {
      // Viewers read plain names; editors read what the column holds, guests marked.
      const shown = readOnly ? peopleNames(activity).join(', ') : peopleCellText(activity.people.map((cell) => valueOf(activity, cell.key)));
      const drafted = draftMarkOf(activity, activity.people.map((cell) => cell.key));
      return (
        <td key={column.key} {...cellProps(at)} className={cx('v3-bk-ro', 'v3-bk-ppl', tone, draftClass(drafted))}>
          {shown ? shown : activity.section ? null : <EmptyValue label="None" />}
          {draftNote(activity, drafted)}
          {said}
        </td>
      );
    }

    if (column.kind === 'minutes' && activity.section) {
      const times = headings.get(activity.id);
      const drafted = draftMarkOf(activity, [SECTION_FIELD_KEY, DURATION_FIELD_KEY]);
      return (
        <td key={column.key} {...cellProps(at)} className={cx('v3-bk-num', draftClass(drafted))}>
          <div className="v3-bk-sec-t">
            {times?.setTime ? <span>{times.setTime}</span> : <VisuallyHidden>No set time</VisuallyHidden>}
            {/* "3 min over" and "3 min free" are for those who can act on them. */}
            {!readOnly && times?.off ? <span className="v3-sec-off">{times.off}</span> : null}
          </div>
          {said}
          {draftNote(activity, drafted)}
        </td>
      );
    }

    if (readOnly) {
      if (column.kind === 'title') {
        return (
          <th scope="row" key={column.key} {...cellProps(at)} className="v3-bk-sticky v3-bk-title">
            {startLine}
            <div className="v3-bk-view">{activity.titleText || <span className="v3-muted">Untitled activity</span>}</div>
            <SongLine activityTitle={activity.titleText} songKeys={activity.songKeys} songs={songs?.[activity.id] ?? []} songItemId={activity.songItemId} readOnly onDetails={openSongDetails} />
          </th>
        );
      }
      if (column.kind === 'minutes') {
        return (
          <td key={column.key} {...cellProps(at)} className="v3-bk-num">
            <div className="tc-dur">
              {activity.durationMinutes > 0 ? (
                <>
                  <span className="tc-dur-n">{durationInputText(activity.durationMinutes)}</span>
                  {/* "3:17" carries its own seconds; whole minutes read "3 min" (issue 355). */}
                  {durationInputText(activity.durationMinutes).includes(':') ? null : <span className="tc-unit">min</span>}
                </>
              ) : (
                <EmptyValue label="0 min" />
              )}
            </div>
          </td>
        );
      }
      const roValue = valueOf(activity, column.key);
      const roParsed = extractCellUrl(roValue);
      return (
        <td key={column.key} {...cellProps(at)} className={cx('v3-bk-rich', tone)}>
          <div className="v3-bk-view">
            <RichTextContent value={roParsed.contentHtml} />
          </div>
          {roParsed.url ? <CellLinkChip url={roParsed.url} /> : null}
        </td>
      );
    }

    if (column.kind === 'title') {
      const drafted = titleDraftMark(activity);
      return (
        <th scope="row" key={column.key} {...cellProps(at)} className={cx('v3-bk-sticky v3-bk-title', draftClass(drafted))}>
          {startLine}
          <TitleInput
            inputRef={registerField(rowIndex, colIndex)}
            label={(activity.section ? 'Section' : 'Activity') + ' title, row ' + (rowIndex + 1)}
            invalid={Boolean(!activity.titleText.trim() && (drafted || activity.id < 0))}
            titleText={activity.titleText}
            readOnly={!open}
            onFocus={onBoxFocus(at)}
            onChange={(text) => {
              setProblem(null);
              edit(activity, column.key, titleToStored(text));
            }}
            onKeyDown={(event) => onFieldKey(event, at)}
          />
          <SongLine
            activityTitle={activity.titleText}
            songKeys={activity.songKeys}
            songKeysEnabled={Boolean(plan.songKeysEnabled)}
            songs={songs?.[activity.id] ?? []}
            songItemId={activity.songItemId}
            readOnly={isDeleted(activity)}
            offline={offline}
            onOpen={() => openSongFor(activity, rowIndex)}
            onDetails={isDeleted(activity) || !openSongDetails ? null : openDetails}
            onKeyChange={(nextKeys) => applySongKey(activity, nextKeys)}
            afterKey={
              activity.songKeys && activity.songItemId !== null && draft?.otherServiceKeyTargets && draft?.applyKeyToOtherService ? (
                <OtherServiceKeyOffer
                  targets={draft.otherServiceKeyTargets(activity.songItemId, activity.id, activity.songKeys)}
                  keys={activity.songKeys}
                  disabled={offline}
                  onApply={draft.applyKeyToOtherService}
                />
              ) : undefined
            }
            add={
              songAddable(activity)
                ? { selected: isHere(rowIndex, colIndex), offline, onAdd: () => openSongFor(activity, rowIndex), onKey: (event) => onSongAddKey(event, at) }
                : undefined
            }
          />
          {rowTag(activity)}
          {draftNote(activity, drafted)}
          {open && problem ? (
            <span className="v3-bk-problem" role="alert">
              {problem}
            </span>
          ) : null}
          {said}
          {rowsReady && !open && !isDeleted(activity) ? (
            // The drag grip (R1): on the row under the mouse, or the selected row on a touch screen.
            <button type="button" tabIndex={-1} className="v3-bk-grip" aria-label={'Drag to reorder ' + name} title="Drag to reorder" {...grip(rowIndex, activity.id)}>
              <Bars3Icon aria-hidden="true" />
            </button>
          ) : null}
        </th>
      );
    }
    // A set time taken off (Convert to activity) is marked where it showed.
    const drafted = draftMarkOf(activity, column.kind === 'minutes' ? [column.key, SECTION_FIELD_KEY] : [column.key]);
    if (column.kind === 'minutes') {
      // What the draft holds that is not a duration stays in the box until it is fixed.
      const held = drafted || activity.id < 0 ? valueOf(activity, column.key) : undefined;
      const raw = held !== undefined && validateLocalField(column.key, held) !== null ? held.trim() : undefined;
      return (
        <td key={column.key} {...cellProps(at)} className={cx('v3-bk-num', draftClass(drafted))}>
          <DurationInput
            inputRef={registerField(rowIndex, colIndex)}
            label={'Duration, ' + name}
            minutes={activity.durationMinutes}
            raw={raw}
            readOnly={!open}
            onFocus={onBoxFocus(at)}
            onChange={(value) => {
              setProblem(null);
              edit(activity, column.key, value);
            }}
            onKeyDown={(event) => onFieldKey(event, at)}
          />
          {open && problem ? (
            <span className="v3-bk-problem" role="alert">
              {problem}
            </span>
          ) : null}
          {said}
          {draftNote(activity, drafted)}
        </td>
      );
    }
    const value = valueOf(activity, column.key);
    const parsedLink = extractCellUrl(value);
    const setCellLink = (nextUrl: string | null) => {
      seal();
      edit(activity, column.key, embedCellUrl(parsedLink.contentHtml, nextUrl));
      seal();
    };
    return (
      <td key={column.key} {...cellProps(at)} className={cx('v3-bk-rich', tone, draftClass(drafted), open && 'v3-bk-on')}>
        {open ? (
          <>
            <RichTextEditor
              label={column.label + ', ' + name}
              value={value}
              toolbar="none"
              onEditor={onEditor}
              autoFocus
              onChange={(next) => edit(activity, column.key, next)}
              onKeyDown={(event, editor) => onRichKey(event, editor, at)}
              className="v3-bk-rte"
            />
            {linkOpen ? (
              <CellLinkField
                initialUrl={parsedLink.url}
                onSubmit={(url) => {
                  setCellLink(url || null);
                  setLinkOpen(false);
                  editor?.commands.focus(undefined, { scrollIntoView: false });
                }}
                onCancel={() => {
                  setLinkOpen(false);
                  editor?.commands.focus(undefined, { scrollIntoView: false });
                }}
                onTab={(shift) => {
                  const moved = go(at, shift ? 'ShiftTab' : 'Tab');
                  if (moved) setLinkOpen(false);
                  return moved;
                }}
              />
            ) : parsedLink.url ? (
              <CellLinkChip
                url={parsedLink.url}
                editable
                onRemove={() => {
                  setCellLink(null);
                  editor?.commands.focus(undefined, { scrollIntoView: false });
                }}
              />
            ) : null}
          </>
        ) : (
          <>
            <div
              role="textbox"
              aria-multiline="true"
              aria-readonly="true"
              aria-label={column.label + ', ' + name}
              tabIndex={-1}
              className="v3-bk-view"
              onFocus={onBoxFocus(at)}
              // A press on the text selects the cell, not the text: the pointer never focuses this box.
              onMouseDown={(event) => event.preventDefault()}
            >
              <RichTextContent value={parsedLink.contentHtml} />
            </div>
            {parsedLink.url ? <CellLinkChip url={parsedLink.url} /> : null}
          </>
        )}
        {draftNote(activity, drafted)}
        {said}
      </td>
    );
  };

  const nowRow = (rowIndex: number) =>
    // Before the first upcoming row; after the last row once every row is past.
    now && rows.length > 0 && now.before === rowIndex ? (
      <tr className="v3-bk-now">
        <td colSpan={table.length}>
          <span>
            <ClockIcon aria-hidden="true" className="v3-ic-s" />
            {now.text}
          </span>
        </td>
      </tr>
    ) : null;

  const width = 'calc(' + table.map((column) => 'var(--v3-bk-' + column.width + ')').join(' + ') + ')';

  const draftRowClass = (activity: PlanActivity) => {
    const row = draft?.rowMarks.get(activity.id);
    if (row?.deleted) return ROW_MARK_CLASS.deleted;
    if (row?.isNew) return ROW_MARK_CLASS.new;
    return row?.moved ? ROW_MARK_CLASS.moved : undefined;
  };

  // Chromium can leave a row line of the pinned Activity column unpainted after a draft reorders rows, takes their marks
  // off, or shows the words of a refused cell in a row that grows for them (runsheet 542). Once the change is painted,
  // the column is unpinned for one layout and draws again.
  const drawn = draft ? rows.map((activity) => activity.id + ':' + (draftRowClass(activity) ?? '') + (activity.section ? ':s' : '')).join() + (problem ?? '') : '';
  useEffect(() => {
    if (!drawn) return;
    let frame = window.requestAnimationFrame?.(() => {
      frame = window.requestAnimationFrame(() => {
        const grid = tableRef.current;
        if (!grid) return;
        grid.setAttribute('data-redraw', '');
        void grid.offsetHeight;
        grid.removeAttribute('data-redraw');
      });
    });
    return () => window.cancelAnimationFrame?.(frame);
  }, [drawn]);

  /** The end of the table, as one step of the draft (B4). */
  const addAtEnd = () => addRow(rows.at(-1)?.id ?? null, false);

  const foot = (
    <div className="v3-bk-foot">
      {readOnly ? null : sectionsOn ? (
        <Menu
          label="Add row"
          triggerClassName="v3-btn"
          placement="up"
          trigger={
            <>
              <PlusIcon aria-hidden="true" className="v3-ic" />
              Add row
            </>
          }
          // With nothing to choose the button is off.
          items={
            locked
              ? []
              : [
                  { id: 'activity', label: 'Activity', onSelect: addAtEnd },
                  { id: 'section', label: 'Section', onSelect: () => addSection(null) },
                ]
          }
        />
      ) : (
        <Button icon={<PlusIcon aria-hidden="true" className="v3-ic" />} disabled={locked} onClick={addAtEnd}>
          Add activity
        </Button>
      )}
      <span className="v3-bk-end">
        {count} {count === 1 ? 'activity' : 'activities'} · Planned end {formatClock(plannedEnd + shift)}
      </span>
      {readOnly ? null : <span className="v3-bk-note">{TABLE_FOOT_NOTE}</span>}
    </div>
  );

  return (
    <div className="v3-bk" ref={frameRef} data-view={view} data-kb={keyboard || undefined} data-foot-below={footBelow || undefined}>
      <div className="v3-bk-box">
        <div
          className="v3-bk-wrap"
          ref={wrapRef}
          role="region"
          tabIndex={-1}
          aria-label={'Table view. ' + count + ' ' + (count === 1 ? 'activity' : 'activities') + ', ' + table.length + ' columns. Scrolls sideways.'}
          onScroll={(event) => {
            // Only a scroll: a size change must not take up a scroll the browser has just cut short.
            scrollAt.current = event.currentTarget.scrollTop;
            syncScroll();
          }}
        >
          {lead ? (
            <>
              <div className="v3-bk-lead v3-bk-lead-head">{lead.header}</div>
              {/* The offline workspace draws its notice strip here (S1): under the header, and over the table once it is scrolled. */}
              <div className="v3-bk-strip" ref={stripRef} />
              <div className="v3-bk-lead">{lead.below}</div>
            </>
          ) : null}
          <div className="v3-bk-top">
            <div className="v3-bk-pos" aria-hidden="true">
              <i ref={thumbRef} />
            </div>
            <button type="button" className="v3-bk-more" aria-label="Show more columns" title="More columns" onClick={showMore}>
              <ChevronRightIcon aria-hidden="true" className="v3-ic" />
            </button>
          </div>
          <table
            className="v3-bk-grid"
            ref={tableRef}
            aria-label={readOnly ? 'Runsheet table' : 'Table grid'}
            style={{ ['--v3-bk-w' as string]: width }}
            data-free={pinned ? undefined : ''}
            onKeyDown={onGridKey}
            onBlur={onGridBlur}
            onInput={() => window.requestAnimationFrame?.(keepCaretInView)}
          >
            <colgroup>
              {table.map((column) => (
                <col key={column.key} className={'v3-bk-c-' + column.width} />
              ))}
            </colgroup>
            <thead>
              <tr>{table.map(header)}</tr>
            </thead>
            <tbody>
              {rows.map((activity, rowIndex) => (
                <Fragment key={activity.id}>
                  {nowRow(rowIndex)}
                  <tr
                    className={cx(draftRowClass(activity), activity.section && 'v3-bk-sec') || undefined}
                    data-row={rowIndex}
                    data-lifted={drag?.id === activity.id ? '' : undefined}
                    data-drop={(drag && drag.to === rowIndex && dropEdge(drag.from, drag.to)) || undefined}
                  >
                    {table.map((column, colIndex) => renderCell(activity, rowIndex, column, colIndex))}
                  </tr>
                </Fragment>
              ))}
              {nowRow(rows.length)}
            </tbody>
          </table>
          {footBelow ? null : foot}
        </div>
        <i className="v3-bk-shade" ref={shadeRef} aria-hidden="true" />
      </div>
      {draft ? (
        <SaveBar
          state={draft.bar.state}
          onCancel={() => {
            close(false);
            draft.bar.onCancel();
          }}
          onSave={draft.bar.onSave}
          onReview={draft.bar.onReview}
          onLeft={draft.bar.onLeft}
          savedMs={draft.bar.savedMs}
        />
      ) : null}
      {footBelow ? foot : null}
      {keyboard && selColumn && selActivity ? (
        <CellBar
          ref={barRef}
          column={selColumn.kind === 'minutes' ? 'Duration' : selColumn.label}
          state={selDraft.state}
          stateTone={selDraft.tone}
          activity={selActivity.titleText || 'Untitled activity'}
          bottom={inset}
          wordTools={wordsSelected && editor ? <PhoneWordTools editor={editor} link={{ open: linkOpen, toggle: () => toggleLinkRef.current() }} /> : null}
          onMove={onBarMove}
        />
      ) : null}
      {/* The size of a block, said when it changes. */}
      <div className="v3-vh" aria-live="polite" aria-atomic="true">
        {cellBlock.rect ? spokenBlock(cellBlock.rect, rows, table) : ''}
      </div>
      <div className="v3-vh" role="status" data-block-note>
        {blockNote ? <span key={blockNote.n}>{blockNote.text}</span> : null}
      </div>
      {blockNote && noteRect && host ? (
        <BlockNote text={blockNote.text} cell={() => cells.current.get(cellId(noteRect.r1, noteRect.c0)) ?? null} wrap={() => wrapRef.current} host={host} />
      ) : null}
      {handleRect && !editing && !menu && !sheet && !asking && songFor === null ? (
        <BlockHandles
          rect={handleRect}
          cell={(row, col) => cells.current.get(cellId(row, col))}
          wrapRef={wrapRef}
          zoom={zoomStore}
          pinnedWidth={stickyWidth}
          bottomEdge={roomEdge}
          onGrab={(end, corner, event) => grabDot(handleRect, end, corner, event)}
        />
      ) : null}
      {menu && menuAt && menuRect && host && (menu.block || readOnly) ? (
        <BlockMenu
          key={menu.id + ':' + menu.col}
          label={readOnly ? 'Selected cells' : cellCount(menuRect) + ' selected cells'}
          cell={() => cells.current.get(cellId(menuAt.row, menuAt.col)) ?? null}
          bottomEdge={roomEdge}
          host={host}
          onClip={(action) => {
            closeMenu(true);
            runClip(action, menuAt);
          }}
          edit={
            readOnly
              ? undefined
              : {
                  texts: textCells(menuRect, blockSource),
                  onFormat: (calls) => formatBlock(menuRect, calls),
                  onClear: () => {
                    closeMenu(true);
                    emptyBlock(menuRect);
                  },
                  delete: { label: deleteLabel(blockRows), disabled: locked || blockRows.length === 0, onDelete: () => askDelete(blockRows) },
                }
          }
          onClose={closeMenu}
        />
      ) : null}
      {menu && menuAt && host && !menu.block && !readOnly ? (
        <CellMenu
          key={menu.id + ':' + menu.col}
          column={table[menuAt.col].label}
          activity={rows[menuAt.row].titleText || 'Untitled activity'}
          cell={() => cells.current.get(cellId(menuAt.row, menuAt.col)) ?? null}
          bottomEdge={roomEdge}
          host={host}
          format={table[menuAt.col].kind === 'rich' && !shut(menuAt) ? { value: valueOf(rows[menuAt.row], table[menuAt.col].key), onChange: (next) => edit(rows[menuAt.row], table[menuAt.col].key, next) } : undefined}
          songLabel={songs?.[rows[menuAt.row].id]?.length || rows[menuAt.row].songItemId !== null ? 'Change song' : rows[menuAt.row].section ? null : 'Add song'}
          section={!sectionsOn ? undefined : rows[menuAt.row].section ? 'heading' : 'activity'}
          deleteLabel={deleteLabel([rows[menuAt.row]])}
          can={{
            'insert-above': rowsReady,
            'insert-below': rowsReady,
            'insert-section': rowsReady,
            convert: rowsReady,
            timing: rowsReady,
            // A heading not saved yet has no row to keep as an activity: it is deleted instead.
            'to-activity': rowsReady && !draft?.newHeading(rows[menuAt.row].id),
            'move-up': rowsReady && menuAt.row > 0,
            'move-down': rowsReady && menuAt.row < rows.length - 1,
            song: !readOnly && Boolean(onSong || searchSongs || songs?.[rows[menuAt.row].id]?.length || rows[menuAt.row].songItemId !== null),
            clear: canClear(menuAt),
            delete: rowsReady,
          }}
          onClip={(action) => {
            closeMenu(true);
            runClip(action, menuAt);
          }}
          onRow={onRowAction}
          onClose={closeMenu}
        />
      ) : null}
      {sheet && draft && host
        ? createPortal(<TableSectionSheet ask={sheet} draft={draft} serviceStart={plan.serviceStartMinutes + shift} onClose={() => setSheet(null)} />, host)
        : null}
      {asking && askedAbout.length > 0 && host
        ? createPortal(
            <DeleteQuestion
              live={rows.filter((row) => !isDeleted(row))}
              gone={askedAbout}
              serviceStart={plan.serviceStartMinutes + shift}
              returnFocusRef={askedFrom}
              locked={locked}
              onCancel={() => setAsking(null)}
              onDelete={deleteAsked}
            />,
            host,
          )
        : null}
      {peopleOpen && !readOnly && selActivity && peopleHost ? (
        <PeoplePicker
          key={selActivity.id}
          activityName={selActivity.titleText || 'Untitled activity'}
          roles={personRoles(selActivity)}
          valueOf={(key) => valueOf(selActivity, key)}
          onChange={(key, value) => edit(selActivity, key, value)}
          search={searchPeople}
          offline={offline}
          cell={() => (selAt ? (cells.current.get(cellId(selAt.row, selAt.col)) ?? null) : null)}
          frame={() => wrapRef.current}
          host={peopleHost}
          inset={peopleInset}
          initialQuery={peopleQuery}
          onClose={(refocus) => closeRef.current(refocus)}
        />
      ) : null}
      {songOpen && songActivity && host ? (
        <SongPicker
          key={songActivity.id}
          activityName={songActivity.titleText || 'Untitled activity'}
          songs={songs?.[songActivity.id] ?? []}
          songItemId={songActivity.songItemId}
          songKeys={songActivity.songKeys}
          songKeysEnabled={Boolean(plan.songKeysEnabled)}
          onKeyChange={(nextKeys) => applySongKey(songActivity, nextKeys)}
          afterKey={
            songActivity.songKeys && songActivity.songItemId !== null && draft?.otherServiceKeyTargets && draft?.applyKeyToOtherService ? (
              <OtherServiceKeyOffer
                targets={draft.otherServiceKeyTargets(songActivity.songItemId, songActivity.id, songActivity.songKeys)}
                keys={songActivity.songKeys}
                disabled={offline}
                onApply={draft.applyKeyToOtherService}
              />
            ) : undefined
          }
          search={searchSongs}
          offline={offline}
          cell={() => cells.current.get(cellId(songRowIndex, titleCol)) ?? null}
          frame={() => wrapRef.current}
          host={host}
          inset={peopleInset}
          onPick={(song) => {
            onSongPicked?.(song);
            draft?.onSongPicked(song);
            seal();
            const writes = songPickWrites(songActivity, song.id, Boolean(plan.songKeysEnabled));
            if (draft?.setMany) draft.setMany(songActivity.id, writes);
            else for (const [field, value] of writes) edit(songActivity, field, value);
            seal();
          }}
          onRemove={() => {
            seal();
            edit(songActivity, SONG_FIELD_KEY, '');
            seal();
          }}
          onClose={(refocus) => {
            setSongFor(null);
            if (refocus) focusCell({ row: songRowIndex, col: titleCol });
          }}
        />
      ) : null}
      {/* Issue 671 F: beside the selected words. A touch keyboard has its tools in the cell bar instead. */}
      <WordBar editor={textOpen && !touch ? editor : null} wrapRef={wrapRef} edge={roomEdge} link={{ open: linkOpen, toggle: () => toggleLinkRef.current() }} />
    </div>
  );
}

function TitleInput({
  inputRef,
  label,
  invalid,
  titleText,
  readOnly,
  onFocus,
  onChange,
  onKeyDown,
}: {
  inputRef: (el: HTMLTextAreaElement | null) => void;
  label: string;
  invalid: boolean;
  titleText: string;
  /** Closed: the same box as open, read-only, so the row keeps its height (C11). Clicks reach the cell, not the box. */
  readOnly: boolean;
  onFocus: () => void;
  onChange: (text: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}) {
  const [draft, setDraft] = useTitleDraft(titleText);
  const own = useRef<HTMLTextAreaElement | null>(null);
  // The cell grows with its text (browsers without field-sizing).
  useLayoutEffect(() => {
    const el = own.current;
    if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [draft]);
  return (
    <textarea
      ref={(el) => {
        own.current = el;
        inputRef(el);
      }}
      rows={1}
      tabIndex={-1}
      readOnly={readOnly}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={draft}
      onFocus={onFocus}
      onChange={(event) => {
        // A title is one line: pasted line breaks become spaces.
        const text = event.target.value.replace(/\s*\n\s*/g, ' ');
        setDraft(text);
        onChange(text);
      }}
      onKeyDown={onKeyDown}
    />
  );
}

function DurationInput({
  inputRef,
  label,
  minutes,
  raw,
  readOnly,
  onFocus,
  onChange,
  onKeyDown,
}: {
  inputRef: (el: HTMLInputElement | null) => void;
  label: string;
  minutes: number;
  /** Invalid text the draft holds: the box shows it. */
  raw?: string;
  /** Closed: the same box as open, read-only (C11). */
  readOnly: boolean;
  onFocus: () => void;
  /** The stored value: minutes ("3", or 197/60 for 3:17), or the text as typed while it is not valid. */
  onChange: (value: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}) {
  const box = useDurationDraft(minutes, onChange, raw);
  // Issue 322: the number, then a small muted "min" right after it ("2min"). Only the number is typed.
  // Issue 355: "3:17" takes seconds and shows no unit.
  return (
    <div className="tc-dur">
      <span className="tc-dur-size" data-v={box.draft || '0'}>
        <input
          ref={inputRef}
          aria-label={label}
          // A text keyboard: phone number pads have no ":" for "3:17".
          inputMode="text"
          autoComplete="off"
          tabIndex={-1}
          readOnly={readOnly}
          value={box.draft}
          aria-invalid={box.invalid || undefined}
          onFocus={onFocus}
          onChange={(event) => box.type(event.target.value)}
          onBlur={box.blur}
          onKeyDown={onKeyDown}
        />
      </span>
      {box.draft.includes(':') ? null : (
        <span className="tc-unit" aria-hidden="true">
          min
        </span>
      )}
    </div>
  );
}
