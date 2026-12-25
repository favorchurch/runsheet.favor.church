'use client';

import type { Editor } from '@tiptap/react';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { HiArrowPath, HiArrowUturnLeft, HiArrowUturnRight, HiBars3, HiCheck, HiChevronDown, HiChevronUp, HiDocumentDuplicate, HiEllipsisVertical, HiExclamationCircle, HiEye, HiLockClosed, HiMusicalNote, HiPencilSquare, HiPlus, HiRectangleStack, HiShare, HiTableCells, HiTrash } from 'react-icons/hi2';

import { htmlToPlainText } from '@/lib/richText';
import { getViewModePreference, setViewModePreference, STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import toast from 'react-hot-toast';

interface RunsheetSnapshot {
  items: RunsheetItemRow[];
  startTime: string;
  musicCellMap: Record<string, boolean>;
  deletedIds: (number | string)[];
  columnOrder?: string[];
  columnWidths?: Record<string, number>;
}
import { DEFAULT_RUNSHEET_TEMPLATE } from '@/constants/defaultRunsheetTemplate';
import {
  FALLBACK_RUNSHEET_COLUMNS,
  isPersonColumn,
  readRunsheetCellValue,
  RESERVED_RUNSHEET_COLUMN_KEYS,
  writeRunsheetCellValue,
} from '@/constants/runsheetColumns';
import {
  formatDurationToHMS,
  formatMinutesToTimeWithSeconds,
  parseDurationInputToMinutes,
  parseTimeToMinutes,
} from '@/lib/runsheetTime';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { classicTimes, rowSection, setTimeText } from '@/v3/sections/read/classicTimes';
import { rockSaveRunsheetItemsFromTable } from '@/server-actions/rockSaveRunsheetItemsFromTable';
import { rockDeleteServiceRunsheet } from '@/server-actions/rockDeleteServiceRunsheet';
import { getRockContentChannelOptions, ContentChannelCategoryOption } from '@/server-actions/getRockContentChannelOptions';
import { rockGetScheduleOptions, ScheduleOption } from '@/server-actions/rockGetScheduleOptions';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import type { RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { DynamicAttributeColumn, RunsheetItemRow, RunsheetDetails, RunsheetColumnMetadata } from '@/types/Runsheet';
import { resolveSiblings, type SiblingChannel } from '@/lib/runsheetSiblings';
import { matchRows, type MatchResult } from '@/lib/runsheetMatch';
import { buildPropagationPlan, isSkippedStatus, type PropagationPlan, type CandidateCellChange } from '@/lib/runsheetPropagate';
import { executePropagationPlan, type PropagationOutcome } from '@/lib/runsheetPropagateExecute';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';
import { PropagateReviewPanel } from './PropagateReviewPanel';
import { PeopleSearchDropdown, parsePeopleString } from './PeopleSearchDropdown';
import { RockRosterRolePicker } from './RockRosterRolePicker';
import { runsheetQueryKeys, useRosterAssignments, useSafeQueryClient } from './runsheetQueries';

function extractChannelDateLabel(name: string): string {
  const parts = name.split('//');
  return parts.length >= 2 ? parts[1].trim() : '';
}
import { filterCategoriesForCampuses, generateRunsheetTitle, titleCampusError } from './CreateRunsheetForm';
import { CELL_ATTRIBUTE, RichTextCell } from './RichTextCell';
import { RichTextContent } from './RichTextContent';
import { RichTextToolbar } from './RichTextToolbar';
import { SongSearchDropdown, parseSongAndKey } from './SongSearchDropdown';
import { SongDetailModal } from './SongDetailModal';
import { ShareRunsheetModal } from './ShareRunsheetModal';
import { ExportPdfButton } from './ExportPdfButton';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { EventTeamRosterCard, ensureRosterItems } from './EventTeamRosterCard';
import { runsheetRowsMatch } from '@/lib/runsheetRowsMatch';
import { REORDER_INDEX_ATTR, usePointerReorder } from './usePointerReorder';
import { useCampusClock } from './useCampusClock';
import { getRunsheetDateKey, getSegmentProgress, type SegmentProgress } from '@/lib/runsheetLiveProgress';

function getNextSunday() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  return d.toISOString().split('T')[0];
}

function extractDateFromChannelName(name: string): string {
  const m1 = name.match(/(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m1) {
    const months: Record<string, number> = {
      january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
      july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
      jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    };
    const month = months[m1[1].toLowerCase()];
    const day = parseInt(m1[2], 10);
    const year = parseInt(m1[3], 10);
    const dt = new Date(year, month, day);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return getNextSunday();
}

interface RunsheetTableEditorProps {
  channelId: number;
  channelName: string;
  columns?: DynamicAttributeColumn[];
  initialColumnMetadata?: RunsheetColumnMetadata;
  initialItems: RunsheetItemRow[];
  initialStartTime?: string;
  initialSubtitle?: string;
  /** Pixel height of an outer page header this editor's own sticky bar must sit below, so the two don't stack on top of each other at `top: 0`. */
  stickyTopOffset?: number;
  readOnly?: boolean;
  canEdit?: boolean;
  editorMode?: 'view' | 'edit';
  onModeChange?: (mode: 'view' | 'edit') => void;
  runsheetCampuses?: string[];
  /** Grow-only editors duplicate Grow runsheets only; see filterCategoriesForCampuses. */
  growOnly?: boolean;
  /** Cache discriminator for the authorized result set; see getRunsheetAccessScope. */
  accessScope?: string;
  onCreated?: (
    channelId: number,
    title: string,
    createdData?: RunsheetDetails,
    rosterData?: RockRosterAssignmentsResult,
  ) => void;
  onDeleted?: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onSaveRef?: (saveFn: () => Promise<boolean>) => void;
  onOptimisticSave?: (updatedData: RunsheetDetails) => void;
  /** Invalidate the authoritative detail query after any attempted write. */
  onSaveSettled?: (channelId: number) => void;
}

/**
 * Live-progress styles. Grid cells are opaque (some are sticky), so a finished
 * row greys every cell's background and text rather than fading the row.
 */
const PAST_ROW_CLASS = '[&>td]:!bg-slate-200 [&>td]:!text-slate-500 [&_*]:!text-slate-500';
const CURRENT_ROW_CLASS = '[&>td]:!bg-orange-50';
const PAST_CARD_CLASS = 'border-slate-300 bg-slate-200 [&_*]:!text-slate-500';
const CURRENT_CARD_CLASS = 'border-orange-400 bg-orange-50 ring-1 ring-orange-300';
/** A section heading: an ink rule, over sunk ground (SECTION_ROW_FILL) until its section is over. */
const SECTION_ROW_CLASS = '!border-t-2 !border-t-slate-900';
/** Not on a past row: every utility is !important here, and this one would win over the past grey. */
const SECTION_ROW_FILL = '[&>td]:bg-slate-100';
const SECTION_CARD_CLASS = 'border-slate-200 border-t-2 !border-t-slate-900 bg-slate-100';

/** Marks the segment planned for right now. */
function NowBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`flex w-fit items-center gap-1 rounded-full bg-orange-700 px-1.5 py-px font-sans text-[9px] font-bold uppercase tracking-wide !text-white ${className}`}
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
      Now
    </span>
  );
}

/** A row plus the clock values derived from the durations above it. */
type ProcessedRow = RunsheetItemRow & {
  calculatedStart: string;
  calculatedEnd: string;
  formattedDuration: string;
  /** Minutes past midnight the row's segment is planned to start and end; drives live progress. */
  startMinutes: number;
  endMinutes: number;
};

/** Start/End/Duration cells are merged across a block of rows via `rowSpan`. */
interface TimeSpan {
  count: number;
  startStr: string;
  endStr: string;
  formattedDuration: string;
}

function computeDefaultDynamicColOrder(cols: DynamicAttributeColumn[]): string[] {
  const filtered = (cols && cols.length > 0 ? cols : FALLBACK_RUNSHEET_COLUMNS).filter(
    (col) => !RESERVED_RUNSHEET_COLUMN_KEYS.includes(col.key),
  );

  const isPlatformCol = (col: DynamicAttributeColumn) => {
    const k = col.key.toUpperCase();
    const n = col.name.toLowerCase();
    return k === 'PLATFORM' || k === 'ANCHORPREACHER' || n.includes('platform') || isPersonColumn(col);
  };

  const isDescriptionCol = (col: DynamicAttributeColumn) => {
    const k = col.key.toUpperCase();
    const n = col.name.toLowerCase();
    return k === 'DESCRIPTION' || k === 'DETIAL' || n.includes('description') || n.includes('detail');
  };

  const platformIdx = filtered.findIndex(isPlatformCol);
  const descIdx = filtered.findIndex(isDescriptionCol);

  if (platformIdx !== -1 && descIdx !== -1 && platformIdx > descIdx) {
    const result = [...filtered];
    const [platformCol] = result.splice(platformIdx, 1);
    result.splice(descIdx, 0, platformCol);
    return result.map((c) => c.key);
  }

  return filtered.map((c) => c.key);
}

/** Builds fresh template rows with unique ids, so every call (reset, auto-load) gets its own set. */
function buildTemplateState() {
  const templateRows: RunsheetItemRow[] = DEFAULT_RUNSHEET_TEMPLATE.map((row, index) => ({
    id: `tmpl_${index}_${Date.now()}`,
    isNew: true,
    title: row.title,
    duration: row.duration,
    attributeValues: {
      ACTIVITYTITLE: row.activityTitle || row.title,
      DESCRIPTION: row.detail,
      DETIAL: row.detail,
    },
    detail: row.detail,
    order: index + 1,
    anchorPreacher: '',
    mainInstrument: '',
    ledLiveScreens: '',
    overlayBroadcast: '',
    lighting: '',
    audio: '',
  }));

  const templateMusicMap: Record<string, boolean> = {};
  [6, 7, 10, 11, 12].forEach((idx) => {
    templateMusicMap[String(templateRows[idx].id)] = true;
    // Flagged as music with no song linked yet — matches the toggle button's
    // convention, so the status survives the first save.
    templateRows[idx].songItemId = 0;
  });

  return { templateRows, templateMusicMap };
}

export function checkIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') return window.matchMedia('(max-width: 767.98px)').matches;
  return window.innerWidth > 0 && window.innerWidth < 768;
}

export function getSegmentSongNames(item: RunsheetItemRow, isMusic: boolean): string[] {
  const songs: string[] = [];

  if (Array.isArray((item as any).songs)) {
    for (const s of (item as any).songs) {
      if (typeof s === 'string' && s.trim()) {
        if (!songs.includes(s.trim())) songs.push(s.trim());
      } else if (s && typeof s.title === 'string' && s.title.trim()) {
        if (!songs.includes(s.title.trim())) songs.push(s.title.trim());
      }
    }
  }

  if (item.attributeValues) {
    for (const [key, val] of Object.entries(item.attributeValues)) {
      const upper = key.toUpperCase();
      if (upper.includes('SONG') && val) {
        const plain = htmlToPlainText(val).trim();
        if (plain) {
          const parts = plain.split(/\n|\r\n|,|•|;/).map((s) => s.trim()).filter(Boolean);
          for (const p of parts) {
            if (!songs.includes(p)) songs.push(p);
          }
        }
      }
    }
  }

  if (isMusic || item.songItemId) {
    const rawTitle = item.attributeValues?.ACTIVITYTITLE || item.title || '';
    const plain = htmlToPlainText(rawTitle).trim();
    if (plain && plain !== 'New Segment') {
      const parsed = parseSongAndKey(plain);
      const titleToUse = parsed.songTitle || plain;
      if (titleToUse && !songs.includes(titleToUse)) {
        songs.push(titleToUse);
      }
    }
  }

  return songs;
}

export function RunsheetTableEditor({
  channelId,
  channelName,
  columns = FALLBACK_RUNSHEET_COLUMNS,
  initialColumnMetadata,
  initialItems,
  initialStartTime = '08:00:00 AM',
  initialSubtitle = '',
  stickyTopOffset = 0,
  readOnly = false,
  canEdit,
  editorMode,
  onModeChange,
  runsheetCampuses,
  growOnly = false,
  accessScope = 'anonymous',
  onCreated,
  onDeleted,
  onDirtyChange,
  onSaveRef,
  onOptimisticSave,
  onSaveSettled,
}: RunsheetTableEditorProps) {
  const isTemplate = isMasterTemplateName(channelName);
  /**
   * A brand-new (or emptied-out) runsheet has nothing to lose, so it starts
   * pre-filled with the template instead of an empty grid — no manual "Reset
   * Form" click needed. Computed once, synchronously, during the first
   * render (not a post-mount effect): a `useEffect` here would paint an
   * empty grid first and only fill it in a tick later, which both flashes
   * and can silently wipe out anything the user managed to type into that
   * empty grid in the meantime.
   */
  const initialTemplateRef = React.useRef<ReturnType<typeof buildTemplateState> | null | undefined>(undefined);
  if (initialTemplateRef.current === undefined) {
    initialTemplateRef.current = !readOnly && initialItems.length === 0 ? buildTemplateState() : null;
  }
  const initialTemplate = initialTemplateRef.current;

  const [items, setItems] = useState<RunsheetItemRow[]>(() =>
    ensureRosterItems(initialTemplate ? initialTemplate.templateRows : initialItems)
  );

  const queryClient = useSafeQueryClient();
  // Always enabled: the roster is shown in read-only mode too.
  const rosterQuery = useRosterAssignments(channelName, true, accessScope);

  /**
   * Rock owns this runsheet's roster but has no roster for it at all — e.g. an
   * MNL service on a schedule (CIW) that none of the five Group Scheduler teams
   * carry. There is nothing to show and nothing to attach, so the card is hidden
   * and the auto-injected `Roster:` rows are dropped below.
   *
   * Deliberately requires `success`: a Rock read that *failed* must fall back to
   * the stored values (fail-soft), not hide a roster the team is about to use.
   */
  const rosterUnavailable =
    rosterQuery.data?.rockManaged === true &&
    rosterQuery.data?.success === true &&
    rosterQuery.data?.linked === false;

  // Drop the placeholder `Roster:` rows `ensureRosterItems` injects on mount, so
  // a runsheet with no findable roster saves no roster rows to Rock at all.
  useEffect(() => {
    if (!rosterUnavailable) return;
    setItems((previous) => {
      const kept = previous.filter(
        (item) => !(item.isNew && typeof item.id === 'string' && item.title?.startsWith('Roster:')),
      );
      // Same length means nothing to strip; returning `previous` keeps the
      // reference stable so this never re-renders in a loop.
      return kept.length === previous.length ? previous : kept;
    });
  }, [rosterUnavailable]);


  const [deletedIds, setDeletedIds] = useState<(number | string)[]>([]);
  const [startTime, setStartTime] = useState(initialStartTime);
  const { drag: rowDrag, getHandleProps: getRowDragHandleProps } = usePointerReorder(
    (fromIndex, toIndex) => handleReorderRow(fromIndex, toIndex),
    readOnly
  );

  const [columnOrder, setColumnOrder] = useState<string[]>(() => {
    if (initialColumnMetadata?.order && initialColumnMetadata.order.length > 0) {
      return initialColumnMetadata.order;
    }
    return computeDefaultDynamicColOrder(columns);
  });

  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    const widths: Record<string, number> = { ...(initialColumnMetadata?.widths || {}) };
    (columns || []).forEach((col) => {
      if (col.width && !widths[col.key]) {
        widths[col.key] = col.width;
      }
    });
    return widths;
  });

  const [draggedColumnKey, setDraggedColumnKey] = useState<string | null>(null);
  const [dragOverColumnKey, setDragOverColumnKey] = useState<string | null>(null);

  const resizingColRef = React.useRef<{
    key: string;
    startX: number;
    startWidth: number;
  } | null>(null);

  const handleResizeStart = (key: string, currentWidth: number, e: React.MouseEvent) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();

    saveSnapshot();

    resizingColRef.current = {
      key,
      startX: e.clientX,
      startWidth: currentWidth,
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!resizingColRef.current) return;
      const { key: colKey, startX, startWidth } = resizingColRef.current;
      const delta = moveEvent.clientX - startX;
      const newWidth = Math.max(60, Math.min(600, Math.round(startWidth + delta)));

      setColumnWidths((prev) => ({
        ...prev,
        [colKey]: newWidth,
      }));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (resizingColRef.current) {
        setIsDirty(true);
        onDirtyChange?.(true);
      }
      resizingColRef.current = null;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleColumnDragStart = (key: string, e: React.DragEvent) => {
    if (readOnly) return;
    e.dataTransfer.setData('text/plain', key);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedColumnKey(key);
  };

  const handleColumnDragOver = (key: string, e: React.DragEvent) => {
    if (readOnly || !draggedColumnKey || draggedColumnKey === key) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumnKey !== key) {
      setDragOverColumnKey(key);
    }
  };

  const handleColumnDrop = (targetKey: string, e: React.DragEvent) => {
    if (readOnly || !draggedColumnKey) return;
    e.preventDefault();
    const sourceKey = draggedColumnKey;
    setDraggedColumnKey(null);
    setDragOverColumnKey(null);

    if (sourceKey === targetKey) return;

    saveSnapshot();

    setColumnOrder((prevOrder) => {
      const currentKeys = dynamicAttrCols.map((c) => c.key);
      const baseOrder = prevOrder.length > 0 ? [...prevOrder] : currentKeys;
      currentKeys.forEach((k) => {
        if (!baseOrder.includes(k)) baseOrder.push(k);
      });

      const sourceIdx = baseOrder.indexOf(sourceKey);
      const targetIdx = baseOrder.indexOf(targetKey);
      if (sourceIdx === -1 || targetIdx === -1) return prevOrder;

      const newOrder = [...baseOrder];
      const [moved] = newOrder.splice(sourceIdx, 1);
      newOrder.splice(targetIdx, 0, moved);
      return newOrder;
    });

    setIsDirty(true);
    onDirtyChange?.(true);
  };

  const handleColumnDragEnd = () => {
    setDraggedColumnKey(null);
    setDragOverColumnKey(null);
  };

  /** The cell currently open for editing, tracked by item ID to avoid index mismatch with roster items. */
  const [editingCell, setEditingCell] = useState<{ itemId: number | string; key: string } | null>(null);

  /**
   * Editor behind the open cell, lifted so the one formatting bar above the
   * grid can drive it — the columns are far too narrow for per-cell toolbars.
   */
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);

  /** Duration edits happen per merged block, so drafts are keyed by row index. */
  const [editingDurationBlockIndex, setEditingDurationBlockIndex] = useState<number | null>(null);
  /** Keyed by row id (not array index) — see handleCommitDurationDrafts for why. */
  const [durationDrafts, setDurationDrafts] = useState<{ [id: string]: string }>({});

  const [isDirty, setIsDirty] = useState(() => !!initialTemplate);

  const [isMobile, setIsMobile] = useState(false);

  const [isOverflowOpen, setIsOverflowOpen] = useState(false);
  const [expandedDetailsMap, setExpandedDetailsMap] = useState<Record<string, boolean>>({});

  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'grid'>('grid');

  useEffect(() => {
    const updateMobile = () => {
      setIsMobile(checkIsMobile());
    };
    updateMobile();
    window.addEventListener('resize', updateMobile);
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 767.98px)') : null;
    mq?.addEventListener?.('change', updateMobile);
    return () => {
      window.removeEventListener('resize', updateMobile);
      mq?.removeEventListener?.('change', updateMobile);
    };
  }, []);

  useEffect(() => {
    let hasStored = false;
    try {
      hasStored = !!window.localStorage.getItem(STORAGE_KEY_VIEW_MODE);
    } catch {
      // Storage blocked (private mode); fall back to the viewport default.
    }
    setMobileViewMode(hasStored ? getViewModePreference() : checkIsMobile() ? 'cards' : 'grid');
  }, []);

  useEffect(() => {
    if (!isOverflowOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOverflowOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOverflowOpen]);
  /** Displayed/persisted subtitle falls back to this when Rock has none set; the baseline for dirty-checking must use the same fallback or an untouched runsheet reads as dirty. */
  const normalizedInitialSubtitle = initialSubtitle || 'Sunday Service';
  const [subtitle, setSubtitle] = useState<string>(normalizedInitialSubtitle);

  useEffect(() => {
    setSubtitle(normalizedInitialSubtitle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSubtitle]);

  /** Baseline fingerprint representing item state as persisted in Rock. */
  interface RowFingerprint {
    title: string;
    order: number;
    startDateTime?: string;
    duration: number;
    songItemId?: number | null;
    attributeValues: Record<string, string>;
  }

  const createRowFingerprint = React.useCallback((item: RunsheetItemRow): RowFingerprint => {
    const richTitle = item.attributeValues?.ACTIVITYTITLE || item.title || '';
    const cleanAttrValues: Record<string, string> = {};
    if (item.attributeValues) {
      Object.entries(item.attributeValues).forEach(([k, v]) => {
        cleanAttrValues[k] = v ?? '';
      });
    }

    return {
      title: richTitle,
      order: item.order,
      startDateTime: item.startDateTime,
      duration: item.duration || 0,
      songItemId: item.songItemId ?? null,
      attributeValues: cleanAttrValues,
    };
  }, []);

  const baselineRef = React.useRef<Map<number | string, RowFingerprint>>(new Map());
  /**
   * Bumped whenever `baselineRef.current` is replaced or mutated, since a ref
   * write alone doesn't trigger a re-render. Without this, `computedDirtyState`
   * memoizes its very first computation (baseline still empty, before the
   * populate effect below has run) and every item looks unsaved forever.
   */
  const [baselineVersion, setBaselineVersion] = useState(0);

  const [propagateSiblings, setPropagateSiblings] = useState<SiblingChannel[]>([]);
  const [propagateCandidates, setPropagateCandidates] = useState<CandidateCellChange[]>([]);
  const [propagateBarDismissed, setPropagateBarDismissed] = useState(false);
  const [propagatePlan, setPropagatePlan] = useState<PropagationPlan | null>(null);
  const [propagateReviewOpen, setPropagateReviewOpen] = useState(false);
  const [propagateApplying, setPropagateApplying] = useState(false);
  const [propagateOutcomes, setPropagateOutcomes] = useState<PropagationOutcome[] | undefined>(undefined);
  const [propagateTargetRows, setPropagateTargetRows] = useState<Map<number, RunsheetItemRow[]>>(new Map());
  /** itemId -> pre-edit title, for rows renamed in the save that triggered propagation (see handleSave). */
  const propagateOldTitlesRef = React.useRef<Map<number, string>>(new Map());
  /** Saved rows removed via the row delete button, kept so a save can offer the removal to siblings. */
  const deletedRowsRef = React.useRef<Map<number, RunsheetItemRow>>(new Map());
  /** Rows deleted in the save that triggered propagation — still needed to match their counterparts. */
  const propagateDeletedRowsRef = React.useRef<RunsheetItemRow[]>([]);

  /** Latest values, read inside the refresh effect below without re-running it on every edit. */
  const isDirtyRef = React.useRef(isDirty);
  isDirtyRef.current = isDirty;
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  /** A cell, card or duration editor is open: its draft is not in `items` yet, so a refresh must not replace rows under it. */
  const isEditingRef = React.useRef(false);
  const baselineLoadedRef = React.useRef(false);

  // Populate the baseline for loaded items that exist in Rock, and keep it in
  // step with every later refetch (see the guard below).
  useEffect(() => {
    const map = new Map<number | string, RowFingerprint>();
    const fullInitialItems = ensureRosterItems(initialItems);

    const isRefresh = baselineLoadedRef.current;
    baselineLoadedRef.current = true;
    if (isRefresh && !initialTemplate) {
      /*
       * The diff behind Save is `items` against this baseline, so the two must
       * not drift apart. Replacing only the baseline while `items` holds older
       * rows (opened from a cached copy, or another editor saved since) turns
       * every stale row into an apparent edit, and the next Save writes it back
       * over newer content in Rock.
       *
       * - Unsaved edits or an open cell editor: keep the baseline, so Save sends
       *   only what this user changed and never rows they did not touch.
       * - Otherwise: if the screen is behind Rock, show Rock's rows.
       */
      if (isDirtyRef.current || isEditingRef.current) return;

      if (!runsheetRowsMatch(itemsRef.current, initialItems)) {
        setItems(fullInitialItems);
        const songs: Record<string, boolean> = {};
        initialItems.forEach((item) => {
          if (item.songItemId !== null && item.songItemId !== undefined) songs[String(item.id)] = true;
        });
        setMusicCellMap(songs);
        // Snapshots taken against the replaced rows would undo into stale content.
        setHistory([]);
        setFuture([]);
      }
    }

    fullInitialItems.forEach((item) => {
      if (typeof item.id === 'number' || (!item.isNew && item.id)) {
        map.set(item.id, createRowFingerprint(item));
      } else if (item.isNew && item.title?.startsWith('Roster:')) {
        // Auto-ensured roster items are part of default structure, store baseline fingerprint
        map.set(item.id, createRowFingerprint(item));
      }
    });
    baselineRef.current = map;
    setBaselineVersion((v) => v + 1);
  }, [initialItems, createRowFingerprint, initialTemplate]);

  // Keep the stored `Roster:` items in step with Rock, so propagate/compare/print
  // never disagree with the card. Rock is the source of truth; these rows are a mirror.
  useEffect(() => {
    const roster = rosterQuery.data;
    if (!roster?.linked || !roster.success) return;
    const personKey = columns.find(isPersonColumn)?.key || columns[0]?.key || 'PLATFORM';

    /** Role title -> the value Rock dictates for it. */
    const rockValue = new Map(
      roster.roles.map((r) => [r.roleTitle, r.people.map((p) => p.name).join(', ')]),
    );

    let itemsChanged = false;
    const next = items.map((item) => {
      if (!item.title || !rockValue.has(item.title)) return item;
      const value = rockValue.get(item.title) as string;
      if ((item.attributeValues?.[personKey] || '') === value) return item;
      itemsChanged = true;
      return { ...item, attributeValues: { ...item.attributeValues, [personKey]: value } };
    });

    /*
     * Re-baseline the mirrored rows. Copying Rock's answer in is not something
     * the user did, so it must not register as an unsaved change: otherwise the
     * runsheet is dirty the moment it loads, prompts "save or discard" on the
     * way out, and — in view mode, where handleSave returns false straight away
     * — can only ever be left by discarding.
     *
     * This runs even when `items` already matched. The baseline effect above
     * rebuilds baselineRef from the *stored* rows whenever initialItems changes
     * (any details refetch), which silently undoes an earlier re-baseline and
     * leaves the runsheet permanently dirty with nothing to save. Only roles
     * Rock dictates are touched, so a genuine edit to any other row still
     * registers.
     */
    let baselineChanged = false;
    next.forEach((item) => {
      if (!item.title || !rockValue.has(item.title)) return;
      const fingerprint = createRowFingerprint(item);
      const previous = baselineRef.current.get(item.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(fingerprint)) {
        baselineRef.current.set(item.id, fingerprint);
        baselineChanged = true;
      }
    });

    if (itemsChanged) setItems(next);
    if (baselineChanged) setBaselineVersion((v) => v + 1);
  }, [rosterQuery.data, columns, items, createRowFingerprint, baselineVersion]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [editingCardIndex, setEditingCardIndex] = useState<number | null>(null);
  isEditingRef.current = editingCell !== null || editingDurationBlockIndex !== null || editingCardIndex !== null;
  /** Draft text for the Card view's Duration field — lets seconds be typed (`00:05:30`) without every keystroke reformatting the input. */
  const [cardDurationDraft, setCardDurationDraft] = useState('');
  /**
   * Draft text for the Card view's Activity Title field. Committing on every
   * keystroke (via `handleAttrValueChange`, which replaces the whole `items`
   * array and pushes an undo snapshot) is heavy enough per-keystroke work that
   * real mobile browsers can drop a character — the space bar interacting
   * with iOS/Android autocorrect being the most commonly hit case — even
   * though it can't be reproduced with synthetic test events. A local draft,
   * committed on blur, keeps typing itself cheap.
   */
  const [cardTitleDraft, setCardTitleDraft] = useState('');
  /** Same draft-until-blur treatment as the title, keyed by attribute column, for every other free-text field in the Card view (Description, etc). */
  const [cardAttrDrafts, setCardAttrDrafts] = useState<{ [key: string]: string }>({});
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [rowToDelete, setRowToDelete] = useState<RunsheetItemRow | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);

  const handleInsertRow = (targetIndex: number, position: 'above' | 'below') => {
    if (readOnly) return;
    // targetIndex is a position within the roster-filtered `processedRows`, which
    // is not necessarily the same slot in the raw `items` array — resolve by the
    // target row's stable id so this stays correct regardless of where roster
    // placeholder rows currently sit.
    const targetId = processedRows[targetIndex]?.id;
    if (targetId === undefined) return;

    saveSnapshot();
    const newRow: RunsheetItemRow = {
      id: `new_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      isNew: true,
      title: 'New Segment',
      order: targetIndex + 1,
      duration: 5,
      attributeValues: { ACTIVITYTITLE: 'New Segment' },
      detail: '',
    };

    setItems((previous) => {
      const realTargetIndex = previous.findIndex((item) => item.id === targetId);
      if (realTargetIndex === -1) return previous;
      const insertIndex = position === 'above' ? realTargetIndex : realTargetIndex + 1;
      const updated = [...previous];
      updated.splice(insertIndex, 0, newRow);
      return updated;
    });
    setIsDirty(true);
    setEditingCell({ itemId: newRow.id, key: 'title' });
  };

  // Duplicate Runsheet Modal State
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateCategories, setDuplicateCategories] = useState<ContentChannelCategoryOption[]>([]);
  const [duplicateSchedules, setDuplicateSchedules] = useState<ScheduleOption[]>([]);
  const [duplicateCategoryId, setDuplicateCategoryId] = useState<number | ''>('');
  const [duplicateDate, setDuplicateDate] = useState(() => extractDateFromChannelName(channelName));
  const [duplicateSession, setDuplicateSession] = useState('');
  const [duplicateTitle, setDuplicateTitle] = useState('');
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [duplicateError, setDuplicateError] = useState('');
  const [loadingDuplicateOptions, setLoadingDuplicateOptions] = useState(false);
  const [loadingDuplicateSchedules, setLoadingDuplicateSchedules] = useState(false);

  useEffect(() => {
    if (!showDuplicateModal) return;
    let cancelled = false;

    async function loadOptions() {
      setLoadingDuplicateOptions(true);
      try {
        const res = await getRockContentChannelOptions();
        if (cancelled) return;
        if (res.success) {
          const filteredCats = filterCategoriesForCampuses(res.categories, runsheetCampuses, growOnly);
          setDuplicateCategories(filteredCats);

          const currentCampus = extractRunsheetCampus(channelName);
          const matchedCat = filteredCats.find((c) => {
            const catCampus = extractRunsheetCampus(c.name);
            return catCampus === currentCampus;
          });

          const defaultCatId = matchedCat ? matchedCat.id : filteredCats.length > 0 ? filteredCats[0].id : '';
          setDuplicateCategoryId((prev) => (prev !== '' ? prev : defaultCatId));
        }
      } catch (err) {
        console.error('Error loading options for duplicate modal:', err);
      } finally {
        if (!cancelled) setLoadingDuplicateOptions(false);
      }
    }

    loadOptions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDuplicateModal]);

  useEffect(() => {
    if (!showDuplicateModal || !duplicateCategoryId) return;
    let cancelled = false;

    async function loadSchedules() {
      setLoadingDuplicateSchedules(true);
      try {
        const res = await rockGetScheduleOptions(Number(duplicateCategoryId), duplicateDate);
        if (cancelled) return;
        if (res.success && res.schedules) {
          setDuplicateSchedules(res.schedules);
          setDuplicateSession((prevSession) => {
            const exists = res.schedules.some((s) => s.name === prevSession);
            if (exists) return prevSession;
            return res.schedules.length > 0 ? res.schedules[0].name : 'AM';
          });
        }
      } catch (err) {
        console.error('Error loading schedules for duplicate modal:', err);
      } finally {
        if (!cancelled) setLoadingDuplicateSchedules(false);
      }
    }

    loadSchedules();
    return () => {
      cancelled = true;
    };
  }, [showDuplicateModal, duplicateCategoryId, duplicateDate]);

  useEffect(() => {
    if (!showDuplicateModal) return;
    const selectedCategory = duplicateCategories.find((c) => c.id === duplicateCategoryId);
    const selectedSchedule = duplicateSchedules.find((s) => s.name === duplicateSession);
    const autoTitle = generateRunsheetTitle(
      duplicateSession,
      duplicateDate,
      selectedSchedule?.timeLabel,
      selectedCategory?.name
    );
    setDuplicateTitle(autoTitle);
  }, [showDuplicateModal, duplicateSession, duplicateDate, duplicateCategoryId, duplicateCategories, duplicateSchedules]);

  /** Global Undo / Redo history stacks */
  const [history, setHistory] = useState<RunsheetSnapshot[]>([]);
  const [future, setFuture] = useState<RunsheetSnapshot[]>([]);

  const [status, setStatus] = useState<{ type: 'idle' | 'saving' | 'success' | 'error'; message?: string }>({
    type: 'idle',
  });

  /**
   * Keyed by row id (not array index) so deleting/reordering rows can't
   * misassign the flag. Driven solely by `songItemId` being set (persisted in
   * Rock as `SONGITEMID`; `0` means "flagged as music, no specific song
   * linked yet", distinct from `null`/absent meaning "not a music cell") —
   * no text heuristic, so an unrelated cell that happens to mention "song"
   * is never auto-flagged.
   */
  const [musicCellMap, setMusicCellMap] = useState<Record<string, boolean>>(() => {
    if (initialTemplate) return initialTemplate.templateMusicMap;

    const map: Record<string, boolean> = {};
    initialItems.forEach((item) => {
      if (item.songItemId !== null && item.songItemId !== undefined) {
        map[String(item.id)] = true;
      }
    });
    return map;
  });

  const [songModalState, setSongModalState] = useState<{
    isOpen: boolean;
    rowId?: number | string | null;
    initialValue?: string;
    initialSongItemId?: number | null;
    readOnly?: boolean;
  }>({ isOpen: false });

  const saveSnapshot = React.useCallback(() => {
    setHistory((prev) => [
      ...prev.slice(-49),
      {
        items: JSON.parse(JSON.stringify(items)),
        startTime,
        musicCellMap: { ...musicCellMap },
        deletedIds: [...deletedIds],
        columnOrder: [...columnOrder],
        columnWidths: { ...columnWidths },
      },
    ]);
    setFuture([]);
  }, [items, startTime, musicCellMap, deletedIds, columnOrder, columnWidths]);

  const handleUndo = React.useCallback(() => {
    if (readOnly || history.length === 0) return;
    const previous = history[history.length - 1];
    const newHistory = history.slice(0, history.length - 1);

    setFuture((prev) => [
      {
        items: JSON.parse(JSON.stringify(items)),
        startTime,
        musicCellMap: { ...musicCellMap },
        deletedIds: [...deletedIds],
        columnOrder: [...columnOrder],
        columnWidths: { ...columnWidths },
      },
      ...prev,
    ]);

    setHistory(newHistory);
    setItems(previous.items);
    setStartTime(previous.startTime);
    setMusicCellMap(previous.musicCellMap);
    setDeletedIds(previous.deletedIds);
    if (previous.columnOrder) setColumnOrder(previous.columnOrder);
    if (previous.columnWidths) setColumnWidths(previous.columnWidths);
    setEditingCell(null);
    setIsDirty(true);
  }, [readOnly, history, items, startTime, musicCellMap, deletedIds, columnOrder, columnWidths]);

  const handleRedo = React.useCallback(() => {
    if (readOnly || future.length === 0) return;
    const next = future[0];
    const newFuture = future.slice(1);

    setHistory((prev) => [
      ...prev,
      {
        items: JSON.parse(JSON.stringify(items)),
        startTime,
        musicCellMap: { ...musicCellMap },
        deletedIds: [...deletedIds],
        columnOrder: [...columnOrder],
        columnWidths: { ...columnWidths },
      },
    ]);

    setFuture(newFuture);
    setItems(next.items);
    setStartTime(next.startTime);
    setMusicCellMap(next.musicCellMap);
    setDeletedIds(next.deletedIds);
    if (next.columnOrder) setColumnOrder(next.columnOrder);
    if (next.columnWidths) setColumnWidths(next.columnWidths);
    setEditingCell(null);
    setIsDirty(true);
  }, [readOnly, future, items, startTime, musicCellMap, deletedIds, columnOrder, columnWidths]);

  useEffect(() => {
    if (readOnly) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod) return;

      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [readOnly, handleUndo, handleRedo]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleDeleteRunsheet = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    let res: Awaited<ReturnType<typeof rockDeleteServiceRunsheet>>;
    try {
      res = await rockDeleteServiceRunsheet(channelId);
    } catch {
      // The server action itself failed (timeout, dropped connection): the
      // delete may have partly run, so report it like any other failure.
      res = { success: false, error: 'Could not reach the server to delete this runsheet. Please try again.' };
    } finally {
      setIsDeleting(false);
    }
    if (res.success) {
      setShowDeleteModal(false);
      onDeleted?.();
    } else {
      // A partial delete leaves rows missing in Rock; refetch so the editor shows the real state.
      onSaveSettled?.(channelId);
      alert(res.error || 'Failed to delete runsheet.');
    }
  };

  // The activity title has its own column, so it is dropped from the dynamic loop.
  const dynamicAttrCols = useMemo(() => {
    const list = columns && columns.length > 0 ? columns : FALLBACK_RUNSHEET_COLUMNS;
    const filtered = list.filter((col) => !RESERVED_RUNSHEET_COLUMN_KEYS.includes(col.key));

    if (columnOrder.length > 0) {
      const orderMap = new Map<string, number>();
      columnOrder.forEach((key, idx) => orderMap.set(key, idx));

      return [...filtered].sort((a, b) => {
        const orderA = orderMap.has(a.key) ? orderMap.get(a.key)! : Number.MAX_SAFE_INTEGER;
        const orderB = orderMap.has(b.key) ? orderMap.get(b.key)! : Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return 0;
      });
    }

    const isPlatformCol = (col: DynamicAttributeColumn) => {
      const k = col.key.toUpperCase();
      const n = col.name.toLowerCase();
      return k === 'PLATFORM' || k === 'ANCHORPREACHER' || n.includes('platform') || isPersonColumn(col);
    };

    const isDescriptionCol = (col: DynamicAttributeColumn) => {
      const k = col.key.toUpperCase();
      const n = col.name.toLowerCase();
      return k === 'DESCRIPTION' || k === 'DETIAL' || n.includes('description') || n.includes('detail');
    };

    const platformIdx = filtered.findIndex(isPlatformCol);
    const descIdx = filtered.findIndex(isDescriptionCol);

    if (platformIdx !== -1 && descIdx !== -1 && platformIdx > descIdx) {
      const result = [...filtered];
      const [platformCol] = result.splice(platformIdx, 1);
      result.splice(descIdx, 0, platformCol);
      return result;
    }

    return filtered;
  }, [columns, columnOrder]);

  const serviceStartMinutes = parseTimeToMinutes(startTime);

  /**
   * The rows' clock times (classicTimes). A timed row and the zero-duration rows
   * that follow it become the merged Start/End/Duration cells: a segment with
   * sub-items shows one time span. A section heading is a block of its own.
   */
  const { processedRows, timeSpanMap, parentBlockMap, times } = useMemo(() => {
    const spans: { [startIndex: number]: TimeSpan } = {};
    const parents: { [itemIndex: number]: number } = {};
    const processed: ProcessedRow[] = [];

    const runsheetItemsOnly = items.filter((item) => !(item.title && item.title.startsWith('Roster:')));

    const times = classicTimes(runsheetItemsOnly, serviceStartMinutes);
    times.rows.forEach((own, index) => {
      const startStr = formatMinutesToTimeWithSeconds(own.startMinutes);
      const endStr = formatMinutesToTimeWithSeconds(own.endMinutes);
      const durStr = own.duration > 0 ? formatDurationToHMS(own.duration) : '';

      processed.push({
        ...runsheetItemsOnly[index],
        order: index + 1,
        calculatedStart: startStr,
        calculatedEnd: endStr,
        formattedDuration: durStr,
        startMinutes: own.startMinutes,
        endMinutes: own.endMinutes,
      });
      parents[index] = own.blockStart;
      if (own.blockStart === index) spans[index] = { count: 1, startStr, endStr, formattedDuration: durStr };
      else spans[own.blockStart].count++;
    });

    return { processedRows: processed, timeSpanMap: spans, parentBlockMap: parents, times };
  }, [items, serviceStartMinutes]);

  /**
   * Live progress on service day: segments whose planned end has passed turn
   * grey and the one planned for right now is highlighted, by the campus clock.
   */
  const campusClock = useCampusClock(channelName);
  const runsheetDateKey = useMemo(() => getRunsheetDateKey(channelName), [channelName]);
  const getRowProgress = (index: number): SegmentProgress | null => {
    const { liveStartMinutes, liveEndMinutes } = times.rows[index];
    return getSegmentProgress(runsheetDateKey, liveStartMinutes, liveEndMinutes, campusClock);
  };

  const editingSection = editingCardIndex === null ? undefined : times.rows[editingCardIndex]?.section;
  const totalDurationFormatted = formatDurationToHMS(times.totalMinutes);
  const activityCount = times.rows.filter((row) => !row.section).length;
  const hasSections = activityCount < times.rows.length;
  const serviceEndFormatted = formatMinutesToTimeWithSeconds(times.plannedEndMinutes);

  useEffect(() => {
    if (editingCardIndex === null) return;
    const row = processedRows[editingCardIndex];
    if (!row) return;
    setCardDurationDraft(formatDurationToHMS(Number(row.duration) || 0));
    setCardTitleDraft(htmlToPlainText(row.attributeValues?.ACTIVITYTITLE || row.title || ''));

    const attrDrafts: { [key: string]: string } = {};
    for (const col of dynamicAttrCols) {
      if (isPersonColumn(col)) continue;
      attrDrafts[col.key] = htmlToPlainText(readRunsheetCellValue(row, col.key));
    }
    setCardAttrDrafts(attrDrafts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingCardIndex]);

  const handleCommitCardTitleDraft = () => {
    if (editingCardIndex === null) return;
    const targetId = processedRows[editingCardIndex]?.id;
    if (targetId === undefined) return;
    handleAttrValueChange(targetId, 'title', cardTitleDraft);
  };

  const handleCommitCardAttrDraft = (colKey: string) => {
    if (editingCardIndex === null) return;
    const targetId = processedRows[editingCardIndex]?.id;
    if (targetId === undefined) return;
    handleAttrValueChange(targetId, colKey, cardAttrDrafts[colKey] ?? '');
  };

  const handleCommitCardDurationDraft = () => {
    if (editingCardIndex === null) return;
    const targetId = processedRows[editingCardIndex]?.id;
    if (targetId === undefined) return;
    const val = parseDurationInputToMinutes(cardDurationDraft);
    setItems((previous) => {
      const idx = previous.findIndex((it) => it.id === targetId);
      if (idx === -1) return previous;
      const updated = [...previous];
      updated[idx] = { ...updated[idx], duration: val };
      return updated;
    });
    setIsDirty(true);
  };

  /** Attribute columns sorted with Person columns first for mobile cards. */
  const sortedAttrCols = useMemo(() => {
    return [...dynamicAttrCols].sort((a, b) => {
      const aIsPerson = isPersonColumn(a);
      const bIsPerson = isPersonColumn(b);
      if (aIsPerson && !bIsPerson) return -1;
      if (!aIsPerson && bIsPerson) return 1;
      return 0;
    });
  }, [dynamicAttrCols]);

  const handleAttrValueChange = (itemId: number | string, key: string, value: string) => {
    if (readOnly) return;
    saveSnapshot();
    setItems((previous) => {
      const updated = [...previous];
      const index = updated.findIndex((it) => it.id === itemId);
      if (index === -1) return previous;
      const item = { ...updated[index] };

      if (key === 'title' || key === 'ACTIVITYTITLE') {
        item.title = value;
        item.attributeValues = { ...(item.attributeValues || {}), ACTIVITYTITLE: value };
      } else {
        writeRunsheetCellValue(item, key, value);
      }

      updated[index] = item;
      return updated;
    });

    setIsDirty(true);
  };

  /**
   * Same as `handleAttrValueChange` for the title, but also persists the
   * linked Song's Rock id. Only reachable while the cell is already a music
   * cell, so a missing link (custom text with no Rock match) still saves as
   * `0` — flagged as music, just not tied to a specific song — rather than
   * `null`, which would silently drop the row's music status.
   */
  const handleSelectSong = (itemId: number | string, formattedSong: string, songItemId: number | null) => {
    if (readOnly) return;
    saveSnapshot();
    setItems((previous) => {
      const updated = [...previous];
      const index = updated.findIndex((it) => it.id === itemId);
      if (index === -1) return previous;
      const item = { ...updated[index] };
      item.title = formattedSong;
      item.attributeValues = { ...(item.attributeValues || {}), ACTIVITYTITLE: formattedSong };
      item.songItemId = songItemId ?? 0;
      updated[index] = item;
      return updated;
    });

    setIsDirty(true);
  };

  const handleCommitDurationDrafts = () => {
    if (readOnly || editingDurationBlockIndex === null) return;
    saveSnapshot();

    // `durationDrafts` is keyed by row id, not by its position in `processedRows`
    // — that position doesn't match a row's slot in the raw `items` array (which
    // also holds hidden "Roster: ..." placeholder rows), especially after a
    // drag reorder. Writing by `items[index]` there would silently edit
    // whatever row happens to occupy that raw slot instead of the one shown.
    setItems((previous) =>
      previous.map((item) => {
        const draft = durationDrafts[String(item.id)];
        return draft === undefined ? item : { ...item, duration: parseDurationInputToMinutes(draft) };
      })
    );

    setIsDirty(true);
    setEditingDurationBlockIndex(null);
    setDurationDrafts({});
  };

  const handleAddRow = () => {
    if (readOnly) return;
    saveSnapshot();
    const newRow: RunsheetItemRow = {
      id: `new_${Date.now()}`,
      isNew: true,
      title: 'New Segment',
      order: items.length + 1,
      duration: 5,
      attributeValues: { ACTIVITYTITLE: 'New Segment' },
      detail: '',
      anchorPreacher: '',
      mainInstrument: '',
      ledLiveScreens: '',
      overlayBroadcast: '',
      lighting: '',
      audio: '',
    };

    setItems((previous) => {
      // Auto-injected "Roster: ..." placeholders trail every real segment, so a
      // plain push would land the new row after them instead of at the visible
      // end of the runsheet — insert just before that roster block instead.
      const rosterStartIndex = previous.findIndex((item) => item.title && item.title.startsWith('Roster:'));
      const insertIndex = rosterStartIndex === -1 ? previous.length : rosterStartIndex;
      const updated = [...previous];
      updated.splice(insertIndex, 0, newRow);
      return updated;
    });
    setIsDirty(true);
    setEditingCell({ itemId: newRow.id, key: 'title' });
  };

  const applyDefaultTemplate = () => {
    saveSnapshot();
    const { templateRows, templateMusicMap } = buildTemplateState();
    const rosterItems = items.filter((item) => item.title && item.title.startsWith('Roster:'));

    setDeletedIds((previous) => [...previous, ...items.filter((item) => !(item.title && item.title.startsWith('Roster:'))).map((item) => item.id)]);
    setItems(ensureRosterItems([...templateRows, ...rosterItems]));
    setMusicCellMap(templateMusicMap);
    setEditingCell(null);
    setIsDirty(true);
    setStatus({ type: 'idle' });
  };

  const handleResetFormClick = () => {
    if (readOnly) return;
    setShowResetModal(true);
  };

  const handleConfirmResetForm = () => {
    applyDefaultTemplate();
    setShowResetModal(false);
  };

  const handleDeleteRow = (id: number | string) => {
    if (readOnly) return;
    saveSnapshot();
    const deletedRow = items.find((item) => item.id === id);
    if (deletedRow && typeof id === 'number') deletedRowsRef.current.set(id, deletedRow);
    setDeletedIds((previous) => [...previous, id]);
    setItems((previous) => previous.filter((item) => item.id !== id));
    setEditingCell(null);
    setIsDirty(true);
  };

  /**
   * Moves the visible row at `fromIndex` into the visible slot at `toIndex`
   * (landing after the target when dragging down, before it when dragging up).
   * Both indices are positions within the roster-filtered `processedRows`, not
   * the raw `items` array — resolved by stable id so a dragged row always lands
   * next to the row the user actually dropped it on, even when hidden
   * "Roster: ..." placeholder rows have thrown off a plain index splice.
   */
  const handleReorderRow = (fromIndex: number, toIndex: number) => {
    if (readOnly || fromIndex === toIndex) return;
    const draggedId = processedRows[fromIndex]?.id;
    const targetId = processedRows[toIndex]?.id;
    if (draggedId === undefined || targetId === undefined) return;

    saveSnapshot();
    setItems((previous) => {
      const updated = [...previous];
      const from = updated.findIndex((item) => item.id === draggedId);
      if (from === -1) return previous;
      const [moved] = updated.splice(from, 1);
      const target = updated.findIndex((item) => item.id === targetId);
      if (target === -1) return previous;
      updated.splice(toIndex > fromIndex ? target + 1 : target, 0, moved);
      return updated;
    });
    setIsDirty(true);
    setEditingCell(null);
  };

  /**
   * Up/down reorder buttons for the Card view. Complements the drag handle with one-tap nudges. A direct swap by id of
   * the two adjacent visible rows.
   */
  const handleMoveCard = (index: number, direction: 'up' | 'down') => {
    if (readOnly) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= processedRows.length) return;

    const draggedId = processedRows[index]?.id;
    const targetId = processedRows[targetIndex]?.id;
    if (draggedId === undefined || targetId === undefined) return;

    saveSnapshot();
    setItems((previous) => {
      const updated = [...previous];
      const fromIndex = updated.findIndex((item) => item.id === draggedId);
      const toIndex = updated.findIndex((item) => item.id === targetId);
      if (fromIndex === -1 || toIndex === -1) return previous;
      [updated[fromIndex], updated[toIndex]] = [updated[toIndex], updated[fromIndex]];
      return updated;
    });
    setIsDirty(true);
  };

  const handleConfirmDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicateTitle.trim()) {
      setDuplicateError('Please enter a target runsheet title.');
      return;
    }

    const finalTitle = duplicateTitle.trim();
    const campusError = titleCampusError(finalTitle, runsheetCampuses, growOnly);
    if (campusError) {
      setDuplicateError(campusError);
      return;
    }

    setIsDuplicating(true);
    setDuplicateError('');

    const runsheetPreparedItems = processedRows.map((row) => ({ ...row, startDateTime: row.calculatedStart }));
    const rosterPreparedItems = items.filter((item) => item.title && item.title.startsWith('Roster:'));
    const allPreparedItems = [...runsheetPreparedItems, ...rosterPreparedItems];

    const res = await rockDuplicateServiceRunsheet(
      finalTitle,
      13,
      duplicateCategoryId ? Number(duplicateCategoryId) : undefined,
      allPreparedItems,
      columns,
      subtitle,
      startTime,
      { order: columnOrder, widths: columnWidths }
    );

    setIsDuplicating(false);

    if (res.success && res.id) {
      setShowDuplicateModal(false);
      if (res.rosterData !== undefined) {
        onCreated?.(res.id, finalTitle, res.data, res.rosterData);
      } else {
        onCreated?.(res.id, finalTitle, res.data);
      }
    } else {
      setDuplicateError(res.error || 'Failed to duplicate runsheet.');
    }
  };

  const computeDiffPayload = React.useCallback(() => {
    const runsheetPreparedItems = processedRows.map((row) => ({ ...row, startDateTime: row.calculatedStart }));
    const rosterPreparedItems = items.filter((item) => item.title && item.title.startsWith('Roster:'));
    const allPreparedItems = [...runsheetPreparedItems, ...rosterPreparedItems];

    const itemsToSave: RunsheetItemRow[] = [];

    allPreparedItems.forEach((item) => {
      const isNewItem = typeof item.id === 'string' || item.isNew;
      if (isNewItem) {
        // Auto-injected roster placeholders (e.g. "Roster: Music Director") keep a
        // stable synthetic id and get a baseline fingerprint on load even though
        // they're flagged `isNew` — if nothing about them has changed since, they
        // aren't a real pending save and shouldn't mark the runsheet dirty.
        if (typeof item.id === 'string' && item.title?.startsWith('Roster:')) {
          const baseline = baselineRef.current.get(item.id);
          if (baseline) {
            const currentFp = createRowFingerprint(item);
            if (JSON.stringify(currentFp) === JSON.stringify(baseline)) {
              return;
            }
          }
        }
        itemsToSave.push(item);
        return;
      }

      const baseline = baselineRef.current.get(item.id);
      if (!baseline) {
        itemsToSave.push(item);
        return;
      }

      const changedKeys: string[] = [];
      const richTitle = item.attributeValues?.ACTIVITYTITLE || item.title || '';
      if (richTitle !== baseline.title) {
        changedKeys.push('title');
        changedKeys.push('ACTIVITYTITLE');
      }

      // Check order
      if (item.order !== baseline.order) {
        changedKeys.push('order');
      }

      // startDateTime is not compared directly: by the time `item` reaches this
      // diff, its startDateTime has been overwritten with `calculatedStart` (a
      // derived "9:00:00 AM" clock string), while baseline.startDateTime holds
      // the original ISO timestamp loaded from Rock — the two are never in the
      // same format, so a naive equality check always reports a change even
      // when nothing moved. Order and duration (checked above/below) already
      // fully determine the calculated start, so they alone are sufficient.

      // Check duration
      if ((item.duration || 0) !== baseline.duration) {
        changedKeys.push('DURATION');
        changedKeys.push('duration');
      }

      // Check songItemId
      if ((item.songItemId ?? null) !== baseline.songItemId) {
        changedKeys.push('SONGITEMID');
        changedKeys.push('songItemId');
      }

      // Check attribute values
      const currentAttrs = item.attributeValues || {};
      const baselineAttrs = baseline.attributeValues || {};

      const allKeys = new Set([...Object.keys(currentAttrs), ...Object.keys(baselineAttrs)]);
      allKeys.forEach((key) => {
        if (key === 'ACTIVITYTITLE') return;
        const curVal = currentAttrs[key] ?? '';
        const baseVal = baselineAttrs[key] ?? '';
        if (curVal !== baseVal) {
          if (!changedKeys.includes(key)) {
            changedKeys.push(key);
          }
        }
      });

      if (changedKeys.length > 0) {
        itemsToSave.push({ ...item, changedKeys });
      }
    });

    return { allPreparedItems, itemsToSave };
  }, [processedRows, items, createRowFingerprint]);

  const computedDirtyState = useMemo(() => {
    if (initialTemplate) return true;
    const { itemsToSave } = computeDiffPayload();
    const startTimeChanged = startTime !== initialStartTime;
    const subtitleChanged = subtitle !== normalizedInitialSubtitle;
    const baseOrder =
      initialColumnMetadata?.order && initialColumnMetadata.order.length > 0
        ? initialColumnMetadata.order
        : computeDefaultDynamicColOrder(columns);
    const baseWidths = initialColumnMetadata?.widths || {};
    const columnMetadataChanged =
      JSON.stringify(columnOrder) !== JSON.stringify(baseOrder) ||
      JSON.stringify(columnWidths) !== JSON.stringify(baseWidths);

    const dirty =
      itemsToSave.length > 0 ||
      deletedIds.length > 0 ||
      startTimeChanged ||
      subtitleChanged ||
      columnMetadataChanged;

    /*
     * "It still says unsaved after I saved" is unactionable without knowing
     * *which* of these is true — a row that never matches its baseline looks
     * identical, from the outside, to a start time that never settles. Dev
     * only; `window.__runsheetDirty` holds the same breakdown for inspection.
     */
    if (dirty && process.env.NODE_ENV !== 'production') {
      /*
       * Say which field differs, inline. `startDateTime` is excluded on purpose:
       * the diff ignores it too, because a prepared row carries a derived clock
       * string where the baseline holds Rock's ISO timestamp.
       */
      const tally: Record<string, number> = {};
      const examples: string[] = [];
      for (const item of itemsToSave) {
        const baseline = baselineRef.current.get(item.id);
        const plain = (v: unknown) => String(v ?? '').replace(/<[^>]*>/g, '');
        if (!baseline) {
          tally['no-baseline'] = (tally['no-baseline'] || 0) + 1;
          if (examples.length < 3) {
            examples.push(`#${item.id} "${plain(item.title).slice(0, 24)}" has no baseline`);
          }
          continue;
        }
        const current = createRowFingerprint(item);
        const keys = new Set([
          ...Object.keys(current.attributeValues || {}),
          ...Object.keys(baseline.attributeValues || {}),
        ]);
        const changed: string[] = [];
        if (current.title !== baseline.title) changed.push('title');
        if (current.order !== baseline.order) changed.push(`order ${baseline.order}->${current.order}`);
        if (current.duration !== baseline.duration) changed.push('duration');
        for (const key of keys) {
          if ((current.attributeValues?.[key] || '') !== (baseline.attributeValues?.[key] || '')) {
            changed.push(`attr:${key}`);
          }
        }
        for (const c of changed) tally[c.split(' ')[0]] = (tally[c.split(' ')[0]] || 0) + 1;
        if (!changed.length) tally['identical-but-queued'] = (tally['identical-but-queued'] || 0) + 1;
        if (examples.length < 3) {
          examples.push(`#${item.id} "${plain(item.title).slice(0, 24)}" ${changed.join(', ') || 'NO DIFF'}`);
        }
      }
      const summary =
        `[runsheet] unsaved: ${itemsToSave.length} rows | ` +
        `${Object.entries(tally).map(([k, v]) => `${k}=${v}`).join(' ') || 'none'} | ` +
        `startTime=${startTimeChanged} subtitle=${subtitleChanged} cols=${columnMetadataChanged} ` +
        `template=${Boolean(initialTemplate)} deleted=${deletedIds.length}`;
      // eslint-disable-next-line no-console
      console.warn(summary, '\n  ' + examples.join('\n  '));
      if (typeof window !== 'undefined') {
        (window as any).__runsheetDirty = { summary, examples, itemsToSave };
      }
    }

    return dirty;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    initialTemplate,
    computeDiffPayload,
    deletedIds.length,
    startTime,
    initialStartTime,
    subtitle,
    normalizedInitialSubtitle,
    columnOrder,
    columnWidths,
    initialColumnMetadata,
    columns,
    baselineVersion,
  ]);

  useEffect(() => {
    setIsDirty(computedDirtyState);
  }, [computedDirtyState]);

  /**
   * Fetches sibling data, builds the match/propagation plan, and opens the
   * review. Only ever triggered by an explicit "Review" click on the bar —
   * a save never opens this on its own.
   */
  const openPropagateReview = React.useCallback(
    async (siblings: SiblingChannel[], candidatesToReview: CandidateCellChange[]) => {
      const batch = await rockGetRunsheetDetailsBatch(siblings.map((s) => s.channelId));
      const targetRowsMap = new Map<number, RunsheetItemRow[]>();
      const matchResultsByChannel = new Map<number, MatchResult>();

      // Rows renamed in the save that triggered propagation have their new title
      // in processedRows, but target siblings still have the old one. Match
      // against the old title so the row pairs up cleanly instead of falling
      // through to "unmatched" (or worse, colliding on a renamed empty slot).
      const oldTitles = propagateOldTitlesRef.current;
      const matchingSourceRows: RunsheetItemRow[] = processedRows.map((row): RunsheetItemRow => {
        if (typeof row.id !== 'number') return row;
        const oldTitle = oldTitles.get(row.id);
        if (oldTitle === undefined) return row;
        return { ...row, title: oldTitle, attributeValues: { ...row.attributeValues, ACTIVITYTITLE: oldTitle } };
      });
      matchingSourceRows.push(...propagateDeletedRowsRef.current);

      for (const result of batch) {
        if (!result.success || !result.data) continue;
        targetRowsMap.set(result.channelId, result.data.items);
        matchResultsByChannel.set(result.channelId, matchRows(matchingSourceRows, result.channelId, result.data.items));
      }

      setPropagateTargetRows(targetRowsMap);
      const plan = buildPropagationPlan(candidatesToReview, matchResultsByChannel, siblings, columns);
      setPropagatePlan(plan);
      setPropagateReviewOpen(true);
    },
    [processedRows, columns]
  );

  const handleSave = React.useCallback(async (): Promise<boolean> => {
    if (readOnly) return false;
    setStatus({ type: 'saving' });
    setEditingCell(null);

    const { allPreparedItems, itemsToSave } = computeDiffPayload();
    const startTimeChanged = startTime !== initialStartTime;

    const baseOrder =
      initialColumnMetadata?.order && initialColumnMetadata.order.length > 0
        ? initialColumnMetadata.order
        : computeDefaultDynamicColOrder(columns);
    const baseWidths = initialColumnMetadata?.widths || {};
    const columnMetadataChanged =
      JSON.stringify(columnOrder) !== JSON.stringify(baseOrder) ||
      JSON.stringify(columnWidths) !== JSON.stringify(baseWidths);

    // If nothing changed, return success early
    if (
      itemsToSave.length === 0 &&
      deletedIds.length === 0 &&
      subtitle === normalizedInitialSubtitle &&
      !startTimeChanged &&
      !columnMetadataChanged
    ) {
      setStatus({ type: 'success', message: 'No changes to save.' });
      setIsDirty(false);
      return true;
    }

    const columnMetadata: RunsheetColumnMetadata = {
      order: columnOrder,
      widths: columnWidths,
    };

    const columnMetadataToSave: RunsheetColumnMetadata | undefined =
      columnMetadataChanged || initialColumnMetadata !== undefined
        ? columnMetadata
        : undefined;

    let result: Awaited<ReturnType<typeof rockSaveRunsheetItemsFromTable>>;
    try {
      result = await rockSaveRunsheetItemsFromTable(
        channelId,
        itemsToSave,
        deletedIds,
        columns,
        subtitle,
        startTimeChanged ? startTime : undefined,
        ...(columnMetadataToSave ? [columnMetadataToSave] : [])
      );
    } catch (err: any) {
      onSaveSettled?.(channelId);
      const msg = err?.message || 'Failed to save changes.';
      setStatus({ type: 'error', message: msg });
      toast.error(msg);
      return false;
    }

    if (process.env.NODE_ENV !== 'production') {
      const results = result.results || [];
      const failed = results.filter((r) => !r.ok);
      // eslint-disable-next-line no-console
      console.warn(
        `[runsheet] save: sent=${itemsToSave.length} success=${result.success} ` +
          `results=${results.length} ok=${results.length - failed.length} failed=${failed.length}` +
          (results.length === 0 && itemsToSave.length > 0
            ? ' | NO RESULTS: rows cannot be remapped to their Rock ids and will stay unsaved'
            : ''),
        failed.length ? failed.slice(0, 3) : '',
      );
    }

    if (result.success) {
      const candidates: CandidateCellChange[] = [];
      const oldTitlesForMatching = new Map<number, string>();
      for (const item of itemsToSave) {
        const res = (result.results || []).find((r) => r.clientId === item.id);
        if (!res || !res.ok || !res.rockId) continue;
        const rockId = res.rockId;
        const isNewItem = typeof item.id === 'string' || item.isNew;
        const newTitle = item.attributeValues?.ACTIVITYTITLE || item.title || '';

        if (isNewItem) {
          candidates.push({
            itemId: rockId,
            itemTitle: newTitle,
            columnKey: 'NEW_ROW',
            columnName: 'New Segment',
            newValue: 'Added segment',
            previousValue: '',
            isNewRow: true,
            sourceRow: { ...item, id: rockId, isNew: false, changedKeys: [] },
          });
          continue;
        }

        const baseline = baselineRef.current.get(rockId);
        if (!baseline) continue;
        if (newTitle !== baseline.title) {
          oldTitlesForMatching.set(rockId, baseline.title);
        }
        for (const key of item.changedKeys || []) {
          if (key === 'title' || key === 'order' || key === 'startDateTime' || key === 'duration' || key === 'songItemId') continue;
          const column = columns.find((c) => c.key === key);
          candidates.push({
            itemId: rockId,
            itemTitle: newTitle,
            columnKey: key,
            columnName: column?.name || key,
            newValue: item.attributeValues?.[key] ?? '',
            previousValue: baseline.attributeValues?.[key] ?? '',
          });
        }
      }
      propagateOldTitlesRef.current = oldTitlesForMatching;

      // Only rows removed with the row delete button — a template reset also
      // fills deletedIds, and offering that would wipe every sibling.
      const deletedRowsForMatching: RunsheetItemRow[] = [];
      for (const id of deletedIds) {
        const row = typeof id === 'number' ? deletedRowsRef.current.get(id) : undefined;
        if (!row) continue;
        deletedRowsForMatching.push(row);
        candidates.push({
          itemId: id as number,
          itemTitle: row.attributeValues?.ACTIVITYTITLE || row.title || '',
          columnKey: 'DELETED_ROW',
          columnName: 'Removed Segment',
          newValue: '',
          previousValue: '',
          isDeletedRow: true,
        });
      }
      propagateDeletedRowsRef.current = deletedRowsForMatching;
      deletedRowsRef.current.clear();

      (result.results || []).forEach((res) => {
        if (res.ok && res.rockId) {
          const item = allPreparedItems.find((it) => it.id === res.clientId);
          if (item) {
            const updatedItem: RunsheetItemRow = { ...item, id: res.rockId, isNew: false };
            baselineRef.current.set(res.rockId, createRowFingerprint(updatedItem));

            if (res.clientId !== res.rockId) {
              setItems((prev) =>
                prev.map((it) => (it.id === res.clientId ? { ...it, id: res.rockId!, isNew: false } : it))
              );
            }
          }
        }
      });

      setStatus({ type: 'success', message: 'Favor Runsheet successfully saved to Rock RMS!' });
      toast.success('Favor Runsheet successfully saved to Rock RMS!');
      // baselineRef was just mutated above; a ref write alone does not
      // re-run computedDirtyState, so the runsheet would keep reporting the
      // rows it had only just saved as still pending.
      setBaselineVersion((v) => v + 1);
      setIsDirty(false);
      setDeletedIds([]);

      const optimisticItems = allPreparedItems
        .map((item) => {
          const savedResult = (result.results || []).find((res) => res.ok && res.clientId === item.id);
          return savedResult?.rockId ? { ...item, id: savedResult.rockId, isNew: false } : { ...item, isNew: false };
        })
        .filter((item) => !deletedIds.includes(item.id));
      onOptimisticSave?.({
        channelId,
        name: channelName,
        subtitle,
        startTime,
        columnMetadata,
        contentChannelTypeId: 13,
        columns,
        items: optimisticItems,
      });
      onSaveSettled?.(channelId);

      /*
       * Offering propagation is a bonus on top of a save that has already
       * succeeded, so it must never decide the save's outcome. This sits
       * outside the try above, and an unhandled rejection here used to escape
       * handleSave *after* Rock had been written and isDirty cleared — leaving
       * Save clickable and "unsaved changes" still prompting on the way out,
       * for work that was in fact saved.
       */
      if (candidates.length > 0) {
        try {
          const channelsRes = await rockGetAvailableRunsheetChannels(false);
          if (channelsRes?.success) {
            const siblings = resolveSiblings(channelId, channelName, channelsRes.channels);
            if (siblings.length > 0) {
              setPropagateSiblings(siblings);
              setPropagateCandidates(candidates);
              setPropagateBarDismissed(false);
              // Show the bar and wait for an explicit "Review" click before
              // opening anything — the review no longer opens on its own.
            }
          }
        } catch (err) {
          console.error('Could not look up sibling runsheets to offer propagation:', err);
        }
      }

      return true;
    } else {
      // Partial or total failure: advance baseline only for succeeded items
      let successCount = 0;
      let failCount = 0;

      (result.results || []).forEach((res) => {
        if (res.ok && res.rockId) {
          successCount++;
          const item = allPreparedItems.find((it) => it.id === res.clientId);
          if (item) {
            const updatedItem: RunsheetItemRow = { ...item, id: res.rockId, isNew: false };
            baselineRef.current.set(res.rockId, createRowFingerprint(updatedItem));

            if (res.clientId !== res.rockId) {
              setItems((prev) =>
                prev.map((it) => (it.id === res.clientId ? { ...it, id: res.rockId!, isNew: false } : it))
              );
            }
          }
        } else if (!res.ok) {
          failCount++;
        }
      });

      const message =
        failCount > 0
          ? `Saved ${successCount} of ${itemsToSave.length} segments; ${failCount} failed. Click Save to retry.`
          : result.error || 'Failed to save changes.';

      setStatus({ type: 'error', message });
      toast.error(message);
      onSaveSettled?.(channelId);
      return false;
    }
  }, [readOnly, computeDiffPayload, deletedIds, subtitle, normalizedInitialSubtitle, startTime, initialStartTime, channelId, channelName, columns, columnOrder, columnWidths, initialColumnMetadata, createRowFingerprint, onOptimisticSave, onSaveSettled]);

  useEffect(() => {
    onSaveRef?.(handleSave);
  }, [onSaveRef, handleSave]);

  const handleOpenPropagateReview = React.useCallback(
    () => openPropagateReview(propagateSiblings, propagateCandidates),
    [openPropagateReview, propagateSiblings, propagateCandidates]
  );

  /**
   * The checkbox is per CHANGE, not per service — checking it selects that
   * change for every matched sibling at once (unmatched ones have nothing to
   * apply and stay excluded regardless).
   */
  const handlePropagateToggleGroup = React.useCallback((itemTitle: string, columnKey: string, nextSelected: boolean) => {
    setPropagatePlan((prev) => {
      if (!prev) return prev;
      return {
        targets: prev.targets.map((t) => ({
          ...t,
          changes: t.changes.map((c) =>
            c.itemTitle === itemTitle && c.columnKey === columnKey && !isSkippedStatus(c.status)
              ? { ...c, selected: nextSelected }
              : c,
          ),
        })),
      };
    });
  }, []);

  const handlePropagateApply = React.useCallback(async () => {
    if (!propagatePlan) return;
    setPropagateApplying(true);
    const toastId = toast.loading('Applying changes to other services...');
    const targetChannelIds = propagatePlan.targets.map((t) => t.channel.channelId);
    try {
      const outcomes = await executePropagationPlan(propagatePlan, propagateTargetRows, columns);
      setPropagateOutcomes(outcomes);

      const allOk = outcomes.every((o) => o.ok);
      const appliedServicesCount = outcomes.filter((o) => o.ok && o.appliedCount > 0).length;

      if (allOk) {
        setPropagateReviewOpen(false);
        setPropagateBarDismissed(true);
        toast.success(
          appliedServicesCount > 0
            ? `Successfully applied changes to ${appliedServicesCount} service${appliedServicesCount === 1 ? '' : 's'}!`
            : 'Changes applied successfully!',
          { id: toastId },
        );
      } else {
        const failedOutcomes = outcomes.filter((o) => !o.ok);
        toast.error(
          `Some changes could not be applied: ${failedOutcomes.map((o) => o.channelName).join(', ')}`,
          { id: toastId },
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to apply changes to other services.', { id: toastId });
    } finally {
      // Invalidate queries for all target channels so switching to other services displays the latest changes
      for (const channelId of targetChannelIds) {
        onSaveSettled?.(channelId);
      }
      setPropagateApplying(false);
    }
  }, [propagatePlan, propagateTargetRows, columns, onSaveSettled]);

  // The template auto-fill above only sets local (dirty) state — without
  // this, a freshly created runsheet's template exists only in the browser
  // until someone remembers to click Save, and is lost entirely if they
  // navigate away first. Auto-saving here guarantees it actually lands in
  // Rock the moment the runsheet is opened.
  const handleSaveRef = React.useRef(handleSave);
  handleSaveRef.current = handleSave;

  const didAutoSaveTemplate = React.useRef(false);
  useEffect(() => {
    if (didAutoSaveTemplate.current || !initialTemplate) return;
    didAutoSaveTemplate.current = true;
    handleSaveRef.current();
  }, [initialTemplate]);

  const handleSaveCard = React.useCallback(
    (index: number) => {
      const targetItem = processedRows[index];
      const targetId = targetItem?.id;

      if (targetId !== undefined) {
        const durationVal = parseDurationInputToMinutes(cardDurationDraft);
        setItems((previous) => {
          const idx = previous.findIndex((it) => it.id === targetId);
          if (idx === -1) return previous;
          const updated = [...previous];
          const item = { ...updated[idx] };
          // A heading has no duration of its own: its stored one is left as it is.
          if (!rowSection(item)) item.duration = durationVal;

          if (!musicCellMap[String(targetId)]) {
            item.title = cardTitleDraft;
            item.attributeValues = { ...(item.attributeValues || {}), ACTIVITYTITLE: cardTitleDraft };
          }

          for (const [colKey, draftVal] of Object.entries(cardAttrDrafts)) {
            writeRunsheetCellValue(item, colKey, draftVal);
          }

          updated[idx] = item;
          return updated;
        });
        setIsDirty(true);
      }

      setEditingCardIndex(null);
      setTimeout(() => {
        handleSaveRef.current();
      }, 0);

      if (targetId !== undefined) {
        setTimeout(() => {
          const el = document.getElementById(`card_item_${targetId}`);
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 100);
      }
    },
    [processedRows, cardDurationDraft, cardTitleDraft, cardAttrDrafts, musicCellMap]
  );

  const closeCell = (itemId: number | string, key: string) => {
    setEditingCell((current) => (current?.itemId === itemId && current?.key === key ? null : current));
    if (mobileViewMode === 'cards') {
      setTimeout(() => {
        handleSaveRef.current();
      }, 100);
    }
  };

  const renderCellContent = (
    rowId: number | string,
    key: string,
    value: string,
    isPersonField = false,
    songItemId: number | null = null,
    forceEdit = false,
    isHeading = false,
  ) => {
    const isActivityTitleColumn = key === 'title';
    const musicCellId = String(rowId);
    const isMusicCell = isActivityTitleColumn && !!musicCellMap[musicCellId];
    const isEditing = !readOnly && (forceEdit || (editingCell?.itemId === rowId && editingCell?.key === key));

    if (isEditing) {
      if (isMusicCell) {
        return (
          <div className="relative">
            <SongSearchDropdown
              initialValue={value ?? ''}
              initialSongItemId={songItemId}
              onSelectSong={(formattedSong, selectedSongId) => {
                handleSelectSong(rowId, formattedSong, selectedSongId);
                if (!forceEdit) closeCell(rowId, key);
              }}
              onOpenFullModal={() => {
                if (!forceEdit) closeCell(rowId, key);
                setSongModalState({
                  isOpen: true,
                  rowId,
                  initialValue: value ?? '',
                  initialSongItemId: songItemId,
                  readOnly,
                });
              }}
              onClose={() => !forceEdit && closeCell(rowId, key)}
            />
          </div>
        );
      }

      if (isPersonField) {
        return (
          <PeopleSearchDropdown
            initialValue={value ?? ''}
            onSelectPerson={(selectedName) => handleAttrValueChange(rowId, key, selectedName)}
            onClose={() => !forceEdit && closeCell(rowId, key)}
          />
        );
      }

      return (
        <RichTextCell
          value={value ?? ''}
          onChange={(html) => handleAttrValueChange(rowId, key, html)}
          onCommit={() => !forceEdit && closeCell(rowId, key)}
          onEditorChange={setActiveEditor}
        />
      );
    }

    return (
      <div className="group relative w-full h-full flex flex-col justify-center">
        {/* A heading is not offered Mark Music. One already marked keeps the button, to unmark it. */}
        {!readOnly && isActivityTitleColumn && (isMusicCell || !isHeading) && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const turningOff = isMusicCell;
              setMusicCellMap((prev) => ({
                ...prev,
                [musicCellId]: !prev[musicCellId],
              }));
              // Persist the flag immediately (not just in local UI state), so a
              // music cell the user never reopens to pick a song still saves
              // as one — `0` means "flagged, no specific song linked yet".
              setItems((previous) => {
                const updated = [...previous];
                const targetIdx = updated.findIndex((it) => it.id === rowId);
                if (targetIdx !== -1) {
                  updated[targetIdx] = { ...updated[targetIdx], songItemId: turningOff ? null : 0 };
                }
                return updated;
              });
              setIsDirty(true);
            }}
            className={`absolute top-1 right-1 z-20 flex h-5 w-5 items-center justify-center rounded transition-all cursor-pointer ${isMusicCell
                ? 'bg-slate-900 text-white shadow-xs hover:bg-black ring-1 ring-slate-700'
                : 'bg-slate-100/90 text-slate-400 hover:bg-slate-200 hover:text-slate-900 opacity-0 group-hover:opacity-100'
              }`}
            title={isMusicCell ? 'Music Cell (Click to toggle off)' : 'Mark cell as Music / Song'}
          >
            <HiMusicalNote className="h-3 w-3" />
          </button>
        )}

        <div
          className={`relative min-h-[24px] w-full h-full flex flex-col justify-center px-2 py-0.5 text-[11px] leading-normal text-slate-900 transition-all ${isMusicCell
              ? 'bg-slate-100/90 border-2 border-slate-400/80 text-slate-950 font-bold ring-1 ring-slate-300 shadow-xs pr-7'
              : readOnly
                ? 'cursor-default'
                : 'cursor-text'
            }`}
          title={
            readOnly
              ? 'Read-only volunteer view'
              : isMusicCell
                ? 'Music Cell - Click to search songs & set key'
                : isPersonField
                  ? 'Click to search Rock for a person'
                  : 'Click to edit'
          }
        >
          {isMusicCell && value ? (
            <div className="flex items-center gap-1 font-semibold text-slate-950">
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setSongModalState({
                    isOpen: true,
                    rowId,
                    initialValue: value ?? '',
                    initialSongItemId: songItemId,
                    readOnly,
                  });
                }}
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-slate-200/90 text-slate-800 hover:bg-slate-300 hover:text-slate-950 transition-colors cursor-pointer"
                title="Click to view song details and charts"
                aria-label="View song details"
              >
                <HiMusicalNote className="h-2.5 w-2.5" />
              </button>
              <RichTextContent value={value ?? ''} />
            </div>
          ) : isPersonField && value ? (
            <div className="flex flex-wrap items-center gap-1 font-medium text-slate-900">
              {parsePeopleString(value).map((person, i, arr) => (
                <span key={i} className="inline-flex items-center gap-1">
                  <span>{person.name}</span>
                  {person.isGuest && (
                    <span className="rounded bg-amber-100 text-amber-900 px-1 py-0.2 text-[10px] font-bold border border-amber-300">
                      Guest
                    </span>
                  )}
                  {i < arr.length - 1 && <span className="text-slate-400 mr-0.5">,</span>}
                </span>
              ))}
            </div>
          ) : (
            <RichTextContent value={value ?? ''} />
          )}
        </div>
      </div>
    );
  };

  function getColumnNumericWidth(key: string, name?: string): number {
    if (columnWidths[key]) return columnWidths[key];
    const upperKey = (key || '').toUpperCase();
    if (upperKey === 'START') {
      return columnWidths['start'] || columnWidths['START'] || 88;
    }
    if (upperKey === 'DURATION') {
      return columnWidths['duration'] || columnWidths['DURATION'] || 78;
    }
    if (key === 'title' || key === 'ACTIVITYTITLE') {
      return columnWidths['title'] || columnWidths['ACTIVITYTITLE'] || 140;
    }
    const lowerName = (name || '').toLowerCase();
    const isDescription =
      upperKey === 'DESCRIPTION' ||
      upperKey === 'DETIAL' ||
      lowerName.includes('description') ||
      lowerName.includes('detail');
    const isMainInstrument =
      upperKey === 'MAININSTRUMENT' ||
      upperKey === 'MAIN_INSTRUMENT' ||
      lowerName.includes('main instrument') ||
      lowerName.includes('instrument');
    const isProgramNotes =
      upperKey === 'PROGRAMNOTES' ||
      upperKey === 'PROGRAM_NOTES' ||
      upperKey === 'PROGRAM NOTES' ||
      upperKey === 'NOTES' ||
      lowerName.includes('program note') ||
      lowerName.includes('notes');
    if (isDescription || isMainInstrument || isProgramNotes) return 150;
    return 100;
  }

  function getColumnStyle(key: string, name?: string): React.CSSProperties {
    if (columnWidths[key]) {
      return { width: `${columnWidths[key]}px`, minWidth: `${Math.min(60, columnWidths[key])}px` };
    }
    const upperKey = (key || '').toUpperCase();
    if (upperKey === 'START') {
      const w = columnWidths['start'] || columnWidths['START'] || 88;
      return { width: `${w}px`, minWidth: `${Math.min(60, w)}px` };
    }
    if (upperKey === 'DURATION') {
      const w = columnWidths['duration'] || columnWidths['DURATION'] || 78;
      return { width: `${w}px`, minWidth: `${Math.min(60, w)}px` };
    }
    if ((key === 'title' || key === 'ACTIVITYTITLE') && (columnWidths['title'] || columnWidths['ACTIVITYTITLE'])) {
      const w = columnWidths['title'] || columnWidths['ACTIVITYTITLE'];
      return { width: `${w}px`, minWidth: `${Math.min(60, w)}px` };
    }

    if (key === 'title' || key === 'ACTIVITYTITLE') {
      return { width: '140px', minWidth: '110px' };
    }

    const lowerName = (name || '').toLowerCase();

    const isDescription =
      upperKey === 'DESCRIPTION' ||
      upperKey === 'DETIAL' ||
      lowerName.includes('description') ||
      lowerName.includes('detail');

    const isMainInstrument =
      upperKey === 'MAININSTRUMENT' ||
      upperKey === 'MAIN_INSTRUMENT' ||
      lowerName.includes('main instrument') ||
      lowerName.includes('instrument');

    const isProgramNotes =
      upperKey === 'PROGRAMNOTES' ||
      upperKey === 'PROGRAM_NOTES' ||
      upperKey === 'PROGRAM NOTES' ||
      upperKey === 'NOTES' ||
      lowerName.includes('program note') ||
      lowerName.includes('notes');

    if (isDescription || isMainInstrument || isProgramNotes) {
      return { width: '150px', minWidth: '130px' };
    }

    return { width: '100px', minWidth: '85px' };
  }

  return (
    <div className="flex w-full max-w-full min-w-0 flex-col gap-2.5">
      {/* Event Team Roster Card */}
      {!rosterUnavailable && (
      <EventTeamRosterCard
        items={items}
        columns={dynamicAttrCols}
        readOnly={readOnly}
        rockLinked={rosterQuery.data?.linked ?? false}
        rockRoles={rosterQuery.data?.roles ?? []}
        rockReadFailed={rosterQuery.data?.success === false}
        editingRoleTitle={
          editingCell
            ? items.find((it) => it.id === editingCell.itemId)?.title?.startsWith('Roster:')
              ? items.find((it) => it.id === editingCell.itemId)?.title || null
              : null
            : null
        }
        onOpenRolePicker={(roleTitle) => {
          const personKey = columns.find(isPersonColumn)?.key || columns[0]?.key || 'PLATFORM';
          const targetItem = items.find((item) => item.title === roleTitle);
          if (targetItem) {
            setEditingCell({ itemId: targetItem.id, key: personKey });
          }
        }}
        renderPeoplePicker={(roleTitle) => {
          const personKey = columns.find(isPersonColumn)?.key || columns[0]?.key || 'PLATFORM';
          const targetItem = items.find((item) => item.title === roleTitle);
          if (!targetItem) return null;

          const roster = rosterQuery.data;
          const linkedRole =
            roster?.linked && roster.success
              ? roster.roles.find((r) => r.roleTitle === roleTitle)
              : undefined;

          if (linkedRole) {
            return (
              <RockRosterRolePicker
                channelName={channelName}
                roleTitle={roleTitle}
                initialPeople={linkedRole.people}
                onSaved={(people) => {
                  handleAttrValueChange(targetItem.id, personKey, people.map((p) => p.name).join(', '));
                  queryClient?.setQueryData(
                    runsheetQueryKeys.rosterAssignments(channelName, accessScope),
                    (current: any) =>
                      current
                        ? {
                            ...current,
                            roles: current.roles.map((r: any) =>
                              r.roleTitle === roleTitle ? { ...r, people } : r,
                            ),
                          }
                        : current,
                  );
                }}
                onClose={() => closeCell(targetItem.id, personKey)}
              />
            );
          }

          const currentVal = readRunsheetCellValue(targetItem, personKey);
          return (
            <PeopleSearchDropdown
              initialValue={currentVal}
              onSelectPerson={(selectedName) => handleAttrValueChange(targetItem.id, personKey, selectedName)}
              onClose={() => closeCell(targetItem.id, personKey)}
            />
          );
        }}
      />
      )}

      <div className="flex w-full max-w-full min-w-0 flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-2 shadow-sm sm:p-3">
        {/* Sticky Locked Header & Toolbar Container — sits just below the app's own sticky nav header (stickyTopOffset), not also at top:0, or the two would overlap. */}
        <div
          style={{ top: stickyTopOffset }}
          className="sticky z-40 bg-white/95 backdrop-blur border-b border-slate-300 p-1.5 sm:p-2 shadow-xs space-y-1 rounded-t-xl -mx-2 -mt-2 sm:-mx-3 sm:-mt-3"
        >
          {isMobile ? (
            /* Mobile Single Compact Row */
            <div className="flex items-center justify-between gap-1.5 min-h-[36px]">
              {/* Left: Channel name & Read Only badge */}
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-xs sm:text-sm font-bold leading-tight text-slate-900 truncate">
                  {channelName}
                </h2>
                {readOnly && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.2 text-[10px] font-bold text-amber-900 border border-amber-300 shrink-0">
                    <HiLockClosed className="h-3 w-3 text-amber-700" />
                    Read Only
                  </span>
                )}
                {isTemplate && (
                  <span className="rounded-md bg-pink-100 px-1.5 py-0.5 text-[10px] font-bold text-pink-800 shrink-0">
                    Template
                  </span>
                )}
              </div>

              {/* Right: Save (when editing) + Edit mode toggle (when authorized) + Overflow menu */}
              <div className="flex items-center gap-1.5 shrink-0">
                {!readOnly && (
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={status.type === 'saving' || !isDirty}
                    aria-label="Save Runsheet"
                    title="Save Runsheet"
                    className="flex h-7 cursor-pointer items-center gap-1 rounded-md bg-pink-700 px-2 text-[11px] font-semibold text-white hover:bg-pink-800 focus:outline-none active:bg-pink-900 disabled:opacity-40"
                  >
                    <HiCheck className="h-3.5 w-3.5" />
                    <span>{status.type === 'saving' ? 'Saving...' : 'Save'}</span>
                  </button>
                )}

                {canEdit !== false && (
                  <div role="group" aria-label="Runsheet mode" className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      aria-label="View mode"
                      title="View mode"
                      aria-pressed={editorMode ? editorMode === 'view' : readOnly}
                      onClick={() => onModeChange?.('view')}
                      className={`flex items-center justify-center rounded-md p-1.5 transition-all cursor-pointer ${(editorMode ? editorMode === 'view' : readOnly)
                        ? 'bg-white text-slate-900 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <HiEye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Edit mode"
                      title="Edit mode"
                      aria-pressed={editorMode ? editorMode === 'edit' : !readOnly}
                      onClick={() => onModeChange?.('edit')}
                      className={`flex items-center justify-center rounded-md p-1.5 transition-all cursor-pointer ${(editorMode ? editorMode === 'edit' : !readOnly)
                        ? 'bg-white text-slate-900 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <HiPencilSquare className="h-4 w-4" />
                    </button>
                  </div>
                )}

                <div className="relative">
                  <button
                    type="button"
                    aria-label="More actions"
                    title="More actions"
                    aria-haspopup="true"
                    aria-expanded={isOverflowOpen}
                    onClick={() => setIsOverflowOpen((prev) => !prev)}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-600"
                  >
                    <HiEllipsisVertical className="h-4 w-4" />
                  </button>

                  {isOverflowOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsOverflowOpen(false)}
                      />
                      <div
                        role="menu"
                        aria-label="More actions menu"
                        aria-orientation="vertical"
                        className="absolute right-0 top-full mt-1.5 z-50 min-w-[190px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl flex flex-col gap-1"
                      >
                        {/* Subtitle and start time live here on mobile so the header stays one row. */}
                        <div role="none" className="flex flex-col gap-1.5 px-2.5 py-1.5">
                          <label className="flex flex-col gap-0.5 text-[10px] font-semibold text-slate-600">
                            Subtitle
                            <input
                              type="text"
                              disabled={readOnly}
                              value={subtitle}
                              onChange={(e) => {
                                setSubtitle(e.target.value);
                                setIsDirty(true);
                              }}
                              placeholder="Sunday Service"
                              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                            />
                          </label>
                          {!isTemplate && (
                            <label className="flex flex-col gap-0.5 text-[10px] font-semibold text-slate-600">
                              Start
                              <input
                                type="text"
                                disabled={readOnly}
                                value={startTime}
                                onChange={(event) => {
                                  setStartTime(event.target.value);
                                  setIsDirty(true);
                                }}
                                placeholder="08:00:00 AM"
                                className="rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                              />
                            </label>
                          )}
                        </div>
                        <div className="my-0.5 border-t border-slate-200" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setShowShareModal(true);
                            setIsOverflowOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          <HiShare className="h-3.5 w-3.5 text-blue-600" />
                          <span>Share</span>
                        </button>

                        <div role="none" className="w-full flex">
                          <ExportPdfButton
                            channelId={channelId}
                            channelName={channelName}
                            hasUnsavedChanges={isDirty}
                          />
                        </div>

                        {!readOnly && (
                          <>
                            <div className="my-0.5 border-t border-slate-200" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handleAddRow();
                                setIsOverflowOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              <HiPlus className="h-3.5 w-3.5 text-blue-600" />
                              <span>Add Row</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handleUndo();
                                setIsOverflowOpen(false);
                              }}
                              disabled={history.length === 0}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                            >
                              <HiArrowUturnLeft className="h-3.5 w-3.5 text-slate-600" />
                              <span>Undo</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handleRedo();
                                setIsOverflowOpen(false);
                              }}
                              disabled={future.length === 0}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                            >
                              <HiArrowUturnRight className="h-3.5 w-3.5 text-slate-600" />
                              <span>Redo</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setDuplicateError('');
                                setShowDuplicateModal(true);
                                setIsOverflowOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              <HiDocumentDuplicate className="h-3.5 w-3.5 text-slate-600" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handleResetFormClick();
                                setIsOverflowOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              <HiArrowPath className="h-3.5 w-3.5 text-blue-600" />
                              <span>Reset Form</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setShowDeleteModal(true);
                                setIsOverflowOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <HiTrash className="h-3.5 w-3.5 text-rose-600" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Desktop Full Header */
            <div className="flex flex-col justify-between gap-1.5 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold leading-tight text-slate-900">{channelName}</h2>
                  {readOnly && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.2 text-[10px] font-bold text-amber-900 border border-amber-300">
                      <HiLockClosed className="h-3 w-3 text-amber-700" />
                      Read Only
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-col items-start gap-0.5">
                  <div className="inline-grid grid-cols-1 items-center rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-xs sm:text-sm font-medium text-white shadow-xs transition-all focus-within:border-slate-600 focus-within:ring-2 focus-within:ring-slate-700">
                    <span className="col-start-1 row-start-1 text-xs sm:text-sm font-medium text-transparent select-none whitespace-pre pointer-events-none px-0.5">
                      {subtitle || 'Sunday Service'}
                    </span>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={subtitle}
                      onChange={(e) => {
                        setSubtitle(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="Sunday Service"
                      className="col-start-1 row-start-1 w-full bg-transparent text-xs sm:text-sm font-medium text-white placeholder:text-white focus:outline-none disabled:bg-transparent px-0.5"
                    />
                  </div>
                  {!readOnly && (
                    <span className="text-[9px] font-semibold text-slate-500 select-none">
                      (Click to edit subtitle)
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {isTemplate && (
                  <span className="rounded-md bg-pink-100 px-2 py-0.5 text-[11px] font-bold text-pink-800">
                    Master Template
                  </span>
                )}
                {!isTemplate && (
                  <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs">
                    <label className="whitespace-nowrap text-[11px] font-semibold text-slate-700" htmlFor="runsheet-start-time">
                      Start:
                    </label>
                    <input
                      id="runsheet-start-time"
                      type="text"
                      disabled={readOnly}
                      className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                      value={startTime}
                      onChange={(event) => {
                        setStartTime(event.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="08:00:00 AM"
                    />
                  </div>
                )}

                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={handleUndo}
                      disabled={history.length === 0}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Undo (⌘Z)"
                    >
                      <HiArrowUturnLeft className="h-3.5 w-3.5 text-slate-700" />
                      <span>Undo</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRedo}
                      disabled={future.length === 0}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Redo (⌘⇧Z)"
                    >
                      <HiArrowUturnRight className="h-3.5 w-3.5 text-slate-700" />
                      <span>Redo</span>
                    </button>

                    <button
                      onClick={handleResetFormClick}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100"
                      title="Reset to the standard Favor Runsheet template"
                    >
                      <HiArrowPath className="h-3.5 w-3.5 text-blue-600" />
                      <span>Reset Form</span>
                    </button>

                    <button
                      onClick={handleAddRow}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100"
                    >
                      <HiPlus className="h-3.5 w-3.5 text-blue-600" />
                      <span>Add Row</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDuplicateError('');
                        setShowDuplicateModal(true);
                      }}
                      className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-900 hover:bg-slate-200 active:bg-slate-300 transition-colors"
                      title="Duplicate current runsheet as a different service time"
                    >
                      <HiDocumentDuplicate className="h-3.5 w-3.5 text-slate-700" />
                      <span>Duplicate</span>
                    </button>

                    <button
                      onClick={() => setShowDeleteModal(true)}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 focus:outline-none"
                      title="Delete this Runsheet"
                    >
                      <HiTrash className="h-3.5 w-3.5 text-rose-600" />
                      <span>Delete</span>
                    </button>

                    <button
                      onClick={handleSave}
                      disabled={status.type === 'saving' || !isDirty}
                      className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-pink-700 px-3 text-[11px] font-semibold text-white hover:bg-pink-800 focus:outline-none active:bg-pink-900 disabled:opacity-40"
                    >
                      <HiCheck className="h-3.5 w-3.5" />
                      <span>{status.type === 'saving' ? 'Saving...' : 'Save Runsheet'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowShareModal(true)}
                  className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100"
                  title="Share the runsheet app"
                >
                  <HiShare className="h-3.5 w-3.5 text-blue-600" />
                  <span>Share</span>
                </button>

                <ExportPdfButton channelId={channelId} channelName={channelName} hasUnsavedChanges={isDirty} />

                {canEdit !== false && (
                  <div role="group" aria-label="Runsheet mode" className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                    <button
                      type="button"
                      aria-label="View mode"
                      title="View mode"
                      aria-pressed={editorMode ? editorMode === 'view' : readOnly}
                      onClick={() => onModeChange?.('view')}
                      className={`flex items-center justify-center rounded-md p-1.5 transition-all cursor-pointer ${(editorMode ? editorMode === 'view' : readOnly)
                        ? 'bg-white text-slate-900 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <HiEye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Edit mode"
                      title="Edit mode"
                      aria-pressed={editorMode ? editorMode === 'edit' : !readOnly}
                      onClick={() => onModeChange?.('edit')}
                      className={`flex items-center justify-center rounded-md p-1.5 transition-all cursor-pointer ${(editorMode ? editorMode === 'edit' : !readOnly)
                        ? 'bg-white text-slate-900 shadow-xs font-bold'
                        : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <HiPencilSquare className="h-4 w-4" />
                    </button>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Formatting bar for whichever cell is open (hidden in read-only mode) */}
        {!readOnly && <RichTextToolbar editor={activeEditor} />}
      </div>

      <ShareRunsheetModal isOpen={showShareModal} onClose={() => setShowShareModal(false)} />

      {/* Duplicate Runsheet Modal */}
      {showDuplicateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Duplicate Runsheet</h3>
            <p className="mt-1 text-xs text-slate-600">
              Duplicate all segments from <span className="font-semibold text-slate-900">&quot;{channelName}&quot;</span> into a new runsheet for a different service time or date.
            </p>

            {duplicateError && (
              <div className="mt-3 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-800 border border-rose-200">
                {duplicateError}
              </div>
            )}

            {loadingDuplicateOptions ? (
              <div className="py-6 text-center text-xs font-medium text-slate-500">
                Loading options from Rock RMS...
              </div>
            ) : (
              <form onSubmit={handleConfirmDuplicate} className="mt-4 flex flex-col gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Category</label>
                  <select
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-none"
                    value={duplicateCategoryId}
                    onChange={(e) => setDuplicateCategoryId(e.target.value ? Number(e.target.value) : '')}
                  >
                    {duplicateCategories.length === 0 && <option value="" disabled>No Categories Available</option>}
                    {duplicateCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Target Date</label>
                  <input
                    type="date"
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-none"
                    value={duplicateDate}
                    onChange={(e) => setDuplicateDate(e.target.value)}
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Target Service Schedule / Time Event
                  </label>
                  <select
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                    value={duplicateSession}
                    disabled={loadingDuplicateSchedules}
                    onChange={(e) => setDuplicateSession(e.target.value)}
                  >
                    {loadingDuplicateSchedules ? (
                      <option value="">Loading existing service times from Rock...</option>
                    ) : duplicateSchedules.length > 0 ? (
                      duplicateSchedules.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name} ({s.timeLabel})
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="AM">AM</option>
                        <option value="PM">PM</option>
                        <option value="All Day">All Day</option>
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Duplicated Runsheet Title
                  </label>
                  <input
                    type="text"
                    required
                    className="w-full rounded-lg border border-slate-300 bg-slate-100 p-2.5 text-xs font-bold text-slate-950 focus:border-slate-900 focus:bg-white focus:outline-none"
                    value={duplicateTitle}
                    onChange={(e) => setDuplicateTitle(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Auto-generated from schedule & date. You can fine-tune this title before duplicating.
                  </p>
                  <div className="mt-3 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setShowDuplicateModal(false)}
                      disabled={isDuplicating}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isDuplicating}
                      className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-black cursor-pointer disabled:opacity-50 shadow-xs"
                    >
                      {isDuplicating ? 'Duplicating...' : 'Duplicate Runsheet'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Modal for Resetting Form */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Reset Runsheet Form?</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Are you sure you want to reset this runsheet to the standard Favor Church template? Any unsaved edits to your segments will be lost.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetForm}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer shadow-xs"
              >
                Yes, Reset Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Deleting Runsheet */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Delete Entire Runsheet?</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete <span className="font-semibold text-slate-900">&quot;{channelName}&quot;</span> from Rock RMS? This action cannot be undone.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteRunsheet}
                disabled={isDeleting}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete Runsheet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Row Confirmation Modal */}
      {rowToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Delete Row?</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete <span className="font-semibold text-slate-900">&quot;{rowToDelete.title || 'Untitled Segment'}&quot;</span>? This action can be undone with Undo (⌘Z).
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRowToDelete(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rowToDelete) {
                    handleDeleteRow(rowToDelete.id);
                    setRowToDelete(null);
                  }
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer shadow-xs"
              >
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}

      {status.type === 'success' && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <HiCheck className="h-4 w-4 shrink-0" />
          <span>{status.message}</span>
        </div>
      )}

      {status.type === 'error' && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <HiExclamationCircle className="h-4 w-4 shrink-0" />
          <span>{status.message}</span>
        </div>
      )}

      {propagateCandidates.length > 0 && !propagateBarDismissed && !propagateReviewOpen && (
        <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-900 shadow-xs">
          <span>
            {propagateSiblings.length} other {extractChannelDateLabel(channelName)} service
            {propagateSiblings.length === 1 ? '' : 's'} — apply your {propagateCandidates.length} change
            {propagateCandidates.length === 1 ? '' : 's'}?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenPropagateReview}
              className="rounded-md bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer shadow-2xs"
            >
              Review
            </button>
            <button
              type="button"
              onClick={() => setPropagateBarDismissed(true)}
              className="rounded-md border border-blue-300 bg-white px-3 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {propagateReviewOpen && propagatePlan && (
        <PropagateReviewPanel
          plan={propagatePlan}
          onToggleGroup={handlePropagateToggleGroup}
          onApply={handlePropagateApply}
          onClose={() => {
            // The review now opens automatically right after save, so the
            // blue bar is really just a leftover trigger for it — closing
            // the review via X should dismiss the whole flow, not leave that
            // bar sitting around to reopen the same (now-stale) review.
            setPropagateReviewOpen(false);
            setPropagateBarDismissed(true);
          }}
          applying={propagateApplying}
          outcomes={propagateOutcomes}
        />
      )}

      {/* Schedule Header & Layout View Toggle */}
      <div className="flex items-center justify-between px-1 max-[389px]:flex-wrap max-[389px]:gap-y-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white shadow-xs">
            <HiTableCells className="h-3.5 w-3.5 text-slate-300" />
            Runsheet Schedule
          </span>
          <span className="text-xs font-semibold text-slate-600">
            ({activityCount} segments)
          </span>
        </div>

        <div role="group" aria-label="Layout view mode" className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 p-1 shadow-2xs">
          <button
            type="button"
            aria-label="Card view"
            title="Card view"
            aria-pressed={mobileViewMode === 'cards'}
            onClick={() => {
              setMobileViewMode('cards');
              setViewModePreference('cards');
            }}
            className={`flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-600 ${mobileViewMode === 'cards'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <HiRectangleStack className="h-4 w-4" />
            <span>Cards</span>
          </button>
          <button
            type="button"
            aria-label="Table view"
            title="Table view"
            aria-pressed={mobileViewMode === 'grid'}
            onClick={() => {
              setMobileViewMode('grid');
              setViewModePreference('grid');
            }}
            className={`flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-600 ${mobileViewMode === 'grid'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <HiTableCells className="h-4 w-4" />
            <span>Table</span>
          </button>
        </div>
      </div>

      {/* Spreadsheet Table View */}
      <div className={`w-full max-w-full min-w-0 flex flex-col gap-1.5 ${mobileViewMode === 'cards' ? 'hidden' : 'block'}`}>
        <div data-testid="table-overflow-container" className="w-full max-w-full overflow-x-auto rounded-xl border border-slate-300 bg-white shadow-xs">
          <table className="w-full min-w-full border-collapse bg-white text-[11px] text-slate-900" style={{ tableLayout: 'fixed' }}>
            <thead className="sticky top-0 z-30 bg-slate-900 text-white shadow-xs">
              <tr className="border-b-2 border-slate-950 text-left font-semibold text-white text-xs tracking-normal">
                {!readOnly && (
                  <th
                    className="sticky top-0 left-0 z-40 bg-slate-900 border-r border-slate-800 p-1 text-center"
                    style={{ width: '28px', minWidth: '28px' }}
                  />
                )}
                <th
                  data-testid="sticky-time-header"
                  className={`sticky top-0 z-40 bg-slate-900 border-r border-slate-800 p-1 text-center font-semibold whitespace-nowrap select-none text-slate-100 relative group ${readOnly ? 'left-0' : 'left-[28px]'}`}
                  style={getColumnStyle('START', 'Start')}
                >
                  <span>Start</span>
                  {!readOnly && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize Start column"
                      draggable={false}
                      onMouseDown={(e) => handleResizeStart('start', getColumnNumericWidth('start', 'Start'), e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-pink-500 active:bg-pink-600 transition-colors z-30"
                    />
                  )}
                </th>
                <th
                  className="sticky top-0 z-30 bg-slate-900 border-r border-slate-800 p-1 text-center font-semibold whitespace-nowrap select-none text-slate-100 relative group"
                  style={getColumnStyle('DURATION', 'Duration')}
                >
                  <span>Duration</span>
                  {!readOnly && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize Duration column"
                      draggable={false}
                      onMouseDown={(e) => handleResizeStart('duration', getColumnNumericWidth('duration', 'Duration'), e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-pink-500 active:bg-pink-600 transition-colors z-30"
                    />
                  )}
                </th>
                <th
                  className="sticky top-0 z-30 bg-slate-900 border-r border-slate-800 p-1 text-center font-semibold whitespace-nowrap select-none text-slate-100 relative group"
                  style={getColumnStyle('title', 'Activity Title')}
                >
                  <span>Activity Title</span>
                  {!readOnly && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize Activity Title column"
                      draggable={false}
                      onMouseDown={(e) => handleResizeStart('title', getColumnNumericWidth('title', 'Activity Title'), e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-pink-500 active:bg-pink-600 transition-colors z-30"
                    />
                  )}
                </th>

                {dynamicAttrCols.map((col) => {
                  const isDraggingThis = draggedColumnKey === col.key;
                  const isDragOverThis = dragOverColumnKey === col.key;

                  return (
                    <th
                      key={col.id}
                      draggable={!readOnly}
                      onDragStart={(e) => handleColumnDragStart(col.key, e)}
                      onDragOver={(e) => handleColumnDragOver(col.key, e)}
                      onDrop={(e) => handleColumnDrop(col.key, e)}
                      onDragEnd={handleColumnDragEnd}
                      className={`sticky top-0 z-30 bg-slate-900 border-r border-slate-800 p-1 text-center font-semibold select-none overflow-hidden text-ellipsis text-slate-100 relative group ${
                        !readOnly ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${isDragOverThis ? 'border-l-2 border-l-pink-400 bg-slate-800' : ''} ${
                        isDraggingThis ? 'opacity-40' : ''
                      }`}
                      style={getColumnStyle(col.key, col.name)}
                      title={col.name}
                    >
                      <span>{col.name}</span>
                      {!readOnly && (
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Resize ${col.name} column`}
                          draggable={false}
                          onMouseDown={(e) => handleResizeStart(col.key, getColumnNumericWidth(col.key, col.name), e)}
                          className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-pink-500 active:bg-pink-600 transition-colors z-30"
                        />
                      )}
                    </th>
                  );
                })}

                {!readOnly && <th className="sticky top-0 z-30 bg-slate-900 p-1 text-center" style={{ width: '48px', minWidth: '48px' }} />}
              </tr>
            </thead>
            <tbody>
              {processedRows.map((item, index) => {
                const spanInfo = timeSpanMap[index];
                const parentBlockIndex = parentBlockMap[index];
                const isDragSource = rowDrag?.fromIndex === index;
                const dropEdge = rowDrag && rowDrag.overIndex === index && rowDrag.fromIndex !== index
                  ? (rowDrag.overIndex > rowDrag.fromIndex ? 'bottom' : 'top')
                  : null;
                const isBlockEditing = !readOnly && editingDurationBlockIndex === parentBlockIndex;
                const currentTitleVal = item.attributeValues?.ACTIVITYTITLE || item.title || '';
                const progress = getRowProgress(index);
                const section = times.rows[index].section;

                return (
                  <tr
                    key={item.id}
                    {...{ [REORDER_INDEX_ATTR]: index }}
                    data-progress={progress ?? undefined}
                    data-section={section ? '' : undefined}
                    className={`border-b border-slate-200 transition-colors hover:bg-slate-50/90 ${isDragSource ? 'bg-blue-50 opacity-60' : ''
                      } ${dropEdge === 'top' ? 'shadow-[inset_0_2px_0_0_#3b82f6] bg-blue-50' : ''} ${dropEdge === 'bottom' ? 'shadow-[inset_0_-2px_0_0_#3b82f6] bg-blue-50' : ''} ${progress === 'past' ? PAST_ROW_CLASS : ''
                      } ${progress === 'current' ? CURRENT_ROW_CLASS : ''}${section ? ` ${SECTION_ROW_CLASS}` : ''}${section && progress !== 'past' ? ` ${SECTION_ROW_FILL}` : ''}`}
                  >
                    {!readOnly && (
                      <td
                        {...getRowDragHandleProps(index)}
                        className="sticky left-0 z-20 bg-white cursor-grab select-none border-r border-slate-200 p-0.5 text-center align-middle text-slate-400 hover:text-slate-700 active:cursor-grabbing"
                        title="Drag handle cell to move whole row"
                      >
                        <HiBars3 className="mx-auto h-4 w-4 pointer-events-none" />
                      </td>
                    )}

                    {spanInfo ? (
                      <td
                        rowSpan={spanInfo.count}
                        style={getColumnStyle('START', 'Start')}
                        data-testid="sticky-time-cell"
                        className={`select-none border-b border-r border-slate-300 bg-slate-50 p-0.5 sm:p-1 text-center align-middle font-mono font-semibold text-slate-800 text-[11px] sticky z-20 ${readOnly ? 'left-0' : 'left-[28px]'}`}
                      >
                        {section ? null : spanInfo.startStr}
                        {progress === 'current' ? <NowBadge className="mx-auto mt-0.5" /> : null}
                      </td>
                    ) : null}

                    {section ? (
                      <td
                        style={getColumnStyle('DURATION', 'Duration')}
                        data-testid="section-set-time"
                        className="border-b border-r border-slate-300 p-0.5 sm:p-1 text-center align-middle font-semibold text-slate-600 text-[11px] break-words"
                        title="Set time"
                      >
                        {setTimeText(section, serviceStartMinutes)}
                      </td>
                    ) : !isBlockEditing ? (
                      spanInfo ? (
                        <td
                          rowSpan={spanInfo.count}
                          style={getColumnStyle('DURATION', 'Duration')}
                          onClick={() => {
                            if (readOnly) return;
                            // Seed from `processedRows`, not raw `items` — the two arrays
                            // don't share indices once hidden "Roster: ..." rows and
                            // reordering are in play (see handleCommitDurationDrafts).
                            const drafts: { [id: string]: string } = {};
                            for (let i = parentBlockIndex; i < parentBlockIndex + spanInfo.count; i++) {
                              const row = processedRows[i];
                              if (row) drafts[String(row.id)] = formatDurationToHMS(Number(row.duration) || 0);
                            }
                            setDurationDrafts(drafts);
                            setEditingDurationBlockIndex(parentBlockIndex);
                          }}
                          className={`select-none border-b border-r border-slate-300 bg-slate-50/90 p-0.5 sm:p-1 text-center align-middle font-mono font-semibold text-slate-800 text-[11px] ${readOnly ? 'cursor-default' : 'cursor-pointer hover:bg-slate-200/60'
                            }`}
                          title={readOnly ? 'Duration' : 'Click to edit duration'}
                        >
                          {spanInfo.formattedDuration || '-'}
                        </td>
                      ) : null
                    ) : (
                      <td
                        style={getColumnStyle('DURATION', 'Duration')}
                        className="relative z-10 border-b border-r border-slate-200 bg-slate-100 p-0.5 text-center align-middle overflow-visible"
                      >
                        <input
                          type="text"
                          autoFocus={index === parentBlockIndex}
                          onFocus={(event) => {
                            const end = event.currentTarget.value.length;
                            event.currentTarget.setSelectionRange(end, end);
                          }}
                          className="w-full min-w-0 rounded border border-pink-600 bg-white px-1 py-0.5 text-center font-mono text-[11px] font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-pink-600"
                          value={durationDrafts[String(item.id)] ?? '00:00:00'}
                          onChange={(event) =>
                            setDurationDrafts((previous) => ({ ...previous, [String(item.id)]: event.target.value }))
                          }
                          onBlur={(event) => {
                            if ((event.relatedTarget as HTMLElement | null)?.tagName === 'INPUT') return;
                            handleCommitDurationDrafts();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === 'Escape') handleCommitDurationDrafts();
                          }}
                          placeholder="00:00:00"
                        />
                      </td>
                    )}

                    <td
                      {...{ [CELL_ATTRIBUTE]: '' }}
                      onMouseDown={(event) => {
                        if (readOnly) return;
                        if (editingCell?.itemId === item.id && editingCell?.key === 'title') return;
                        const target = event.target as HTMLElement;
                        if (target.closest('a') || target.closest('button')) return;
                        event.preventDefault();
                        setEditingCell({ itemId: item.id, key: 'title' });
                      }}
                      className={`border-r border-slate-200 p-0 align-middle h-full cursor-text hover:bg-slate-100/80 transition-colors ${
                        editingCell?.itemId === item.id && editingCell?.key === 'title'
                          ? 'relative z-50 overflow-visible'
                          : 'overflow-hidden'
                      }${section ? ' [&_*]:!font-bold [&_*]:!text-sm' : ''}`}
                      style={getColumnStyle('title', 'Activity Title')}
                    >
                      {renderCellContent(item.id, 'title', currentTitleVal, false, item.songItemId ?? null, false, !!section)}
                    </td>

                    {dynamicAttrCols.map((col) => {
                      const isCellEditing = editingCell?.itemId === item.id && editingCell?.key === col.key;
                      return (
                        <td
                          key={col.id}
                          {...{ [CELL_ATTRIBUTE]: '' }}
                          onMouseDown={(event) => {
                            if (readOnly) return;
                            if (editingCell?.itemId === item.id && editingCell?.key === col.key) return;
                            const target = event.target as HTMLElement;
                            if (target.closest('a') || target.closest('button')) return;
                            event.preventDefault();
                            setEditingCell({ itemId: item.id, key: col.key });
                          }}
                          className={`border-r border-slate-200 p-0 align-middle text-slate-900 h-full cursor-text hover:bg-slate-100/80 transition-colors ${
                            isCellEditing ? 'relative z-50 overflow-visible' : 'overflow-hidden'
                          }`}
                          style={getColumnStyle(col.key, col.name)}
                        >
                          {renderCellContent(item.id, col.key, readRunsheetCellValue(item, col.key), isPersonColumn(col))}
                        </td>
                      );
                    })}

                    {!readOnly && (
                      <td className="p-0.5 text-center align-middle">
                        <div className="flex items-center justify-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleInsertRow(index, 'above')}
                            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-blue-600 hover:bg-blue-50"
                            title="Insert Row Above (Excel style)"
                          >
                            <HiPlus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRowToDelete(item)}
                            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-rose-600 hover:bg-rose-50"
                            title="Delete Row"
                          >
                            <HiTrash className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {processedRows.length > 0 && (
              <tfoot className="border-t-2 border-slate-300 bg-slate-100/95 text-slate-800 text-[11px] font-semibold">
                <tr>
                  {!readOnly && <td className="p-0.5 border-r border-slate-200 bg-slate-100" />}
                  <td
                    style={getColumnStyle('START', 'Start')}
                    className="border-r border-slate-300 p-1 text-center font-mono font-bold text-slate-900 bg-slate-200/80"
                  >
                    {serviceEndFormatted}
                  </td>
                  <td
                    style={getColumnStyle('DURATION', 'Duration')}
                    className="border-r border-slate-300 p-1 text-center font-mono font-bold text-slate-700 bg-slate-200/50"
                  >
                    {totalDurationFormatted}
                  </td>
                  <td colSpan={1 + dynamicAttrCols.length + (readOnly ? 0 : 1)} className="p-1 px-3 text-left font-medium text-slate-700 bg-slate-100">
                    <span className="font-bold text-slate-900">Service End:</span> {serviceEndFormatted} &bull; <span className="text-slate-600">{hasSections ? 'Activity time: ' : 'Total Duration: '}{totalDurationFormatted}</span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Card Timeline View for phones and iPads/tablets (when mobileViewMode === 'cards') */}
      {mobileViewMode === 'cards' && (
        <div className="flex flex-col gap-1.5">
          {processedRows.map((item, index) => {
            const currentTitleVal = item.attributeValues?.ACTIVITYTITLE || item.title || '';
            const isMusic = !!musicCellMap[String(item.id)];
            const plainTitle = htmlToPlainText(currentTitleVal) || 'New Segment';
            const isDragSource = rowDrag?.fromIndex === index;
            const dropEdge = rowDrag && rowDrag.overIndex === index && rowDrag.fromIndex !== index
              ? (rowDrag.overIndex > rowDrag.fromIndex ? 'bottom' : 'top')
              : null;
            const songNames = getSegmentSongNames(item, isMusic);
            const otherDeptCols = sortedAttrCols.filter(
              (col) => !col.key.toUpperCase().includes('SONG') && !col.name.toUpperCase().includes('SONG')
            );
            const isExpanded = !!expandedDetailsMap[String(item.id)];
            const populatedDeptCols = otherDeptCols.filter((col) => !!readRunsheetCellValue(item, col.key));
            const progress = getRowProgress(index);
            const section = times.rows[index].section;

            return (
              <div
                id={`card_item_${item.id}`}
                key={item.id}
                {...{ [REORDER_INDEX_ATTR]: index }}
                onClick={() => !readOnly && setEditingCardIndex(index)}
                data-progress={progress ?? undefined}
                data-section={section ? '' : undefined}
                className={`rounded-xl border p-2 sm:p-2.5 shadow-xs flex flex-col gap-1.5 transition-all active:bg-slate-50 cursor-pointer scroll-mt-4 ${progress === 'past' ? PAST_CARD_CLASS : progress === 'current' ? CURRENT_CARD_CLASS : section ? SECTION_CARD_CLASS : 'border-slate-200 bg-white'
                  } ${isDragSource ? 'opacity-60' : ''
                  } ${dropEdge === 'top' ? 'shadow-[0_-3px_0_0_#3b82f6]' : ''} ${dropEdge === 'bottom' ? 'shadow-[0_3px_0_0_#3b82f6]' : ''}`}
              >
                {/* The live card's "Now" mark does not fit beside the buttons on a narrow phone, so its row may wrap. */}
                <div className={`flex items-center justify-between${progress === 'current' ? ' flex-wrap gap-y-1 sm:flex-nowrap' : ''}`}>
                  <div className="flex items-center gap-1.5">
                    {!readOnly && (
                      <span
                        {...getRowDragHandleProps(index)}
                        role="button"
                        aria-label="Drag to reorder"
                        title="Drag to reorder"
                        className="-ml-1 flex h-7 w-7 cursor-grab select-none items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
                      >
                        <HiBars3 className="h-4 w-4 pointer-events-none" />
                      </span>
                    )}
                    {section ? (
                      <span className="text-[11px] font-semibold text-slate-600" data-testid="section-set-time">
                        {setTimeText(section, serviceStartMinutes)}
                      </span>
                    ) : (
                      <span className="font-mono text-xs font-bold text-blue-900 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                        {item.calculatedStart}
                      </span>
                    )}
                    {progress === 'current' ? <NowBadge /> : null}
                    {item.formattedDuration ? (
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        ({item.formattedDuration})
                      </span>
                    ) : null}
                  </div>

                  <div className={`flex items-center gap-1.5${progress === 'current' ? ' ml-auto sm:ml-0' : ''}`} onClick={(e) => e.stopPropagation()}>
                    {isMusic && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSongModalState({
                            isOpen: true,
                            rowId: item.id,
                            initialValue: currentTitleVal,
                            initialSongItemId: item.songItemId ?? null,
                            readOnly,
                          });
                        }}
                        className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 transition-colors cursor-pointer"
                        title="Linked Song (Click to view details)"
                        aria-label="Linked Song"
                      >
                        <HiMusicalNote className="h-3 w-3 text-slate-700" />
                      </button>
                    )}

                    {!readOnly && (
                      <div className="flex items-center gap-2 sm:gap-0 sm:overflow-hidden sm:rounded sm:border sm:border-slate-300">
                        <button
                          type="button"
                          onClick={() => handleMoveCard(index, 'up')}
                          disabled={index === 0}
                          title="Move up"
                          className="flex min-h-11 min-w-11 items-center justify-center rounded border border-slate-300 bg-white p-1 text-slate-600 sm:rounded-none sm:border-0 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pink-600 sm:min-h-0 sm:min-w-0"
                        >
                          <HiChevronUp className="h-5 w-5 sm:h-3.5 sm:w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveCard(index, 'down')}
                          disabled={index === processedRows.length - 1}
                          title="Move down"
                          className="flex min-h-11 min-w-11 items-center justify-center rounded border border-slate-300 bg-white p-1 text-slate-600 sm:rounded-none sm:border-0 sm:border-l hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pink-600 sm:min-h-0 sm:min-w-0"
                        >
                          <HiChevronDown className="h-5 w-5 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </div>
                    )}

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => setEditingCardIndex(index)}
                        className={`rounded bg-pink-700 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-pink-800 cursor-pointer shadow-xs${progress === 'current' ? ' min-h-11 sm:min-h-0' : ''}`}
                      >
                        Edit Card
                      </button>
                    )}
                  </div>
                </div>

                {/* One size class each: every utility is !important here, so an added one would lose to text-xs. */}
                <h4 className={`font-bold text-slate-900 ${section ? 'text-base' : 'text-xs sm:text-sm'} break-words whitespace-normal leading-tight my-0.5`}>{plainTitle}</h4>

                {/* Song names at top of card */}
                {songNames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 my-0.5" data-testid="card-song-names">
                    <HiMusicalNote className="h-3.5 w-3.5 text-pink-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-700">Songs:</span>
                    <div className="flex flex-wrap gap-1">
                      {songNames.map((sName, sIdx) => (
                        <span
                          key={sIdx}
                          className="inline-flex items-center rounded-md bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700 border border-purple-200"
                        >
                          {sName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Expandable Details Section for other department fields */}
                {populatedDeptCols.length > 0 && (
                  <div className="mt-1 pt-1 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Hide details for ${plainTitle}` : `Show details for ${plainTitle}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedDetailsMap((prev) => ({
                          ...prev,
                          [String(item.id)]: !prev[String(item.id)],
                        }));
                      }}
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer select-none py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-600 rounded"
                    >
                      <HiChevronDown
                        className={`h-4 w-4 text-slate-500 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                      <span>{isExpanded ? 'Hide details' : 'Show details'}</span>
                      <span className="text-[11px] text-slate-400 font-normal">
                        ({populatedDeptCols.length} {populatedDeptCols.length === 1 ? 'field' : 'fields'})
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="flex flex-col gap-1.5 mt-1.5" data-testid={`card-details-${item.id}`}>
                        {populatedDeptCols.map((col) => {
                          const val = readRunsheetCellValue(item, col.key);
                          return (
                            <div key={col.id} className="rounded-md bg-slate-50 border border-slate-200 p-2 text-xs">
                              <span className="font-extrabold text-[9px] uppercase tracking-wider text-slate-500 block mb-0.5">
                                {col.name}
                              </span>
                              <div className="break-words whitespace-normal text-slate-800 text-xs leading-normal">
                                {renderCellContent(item.id, col.key, val, isPersonColumn(col))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Card View Summary Card */}
          {processedRows.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-100/90 p-2 sm:p-2.5 flex items-center justify-between text-xs text-slate-700">
              <span className="font-bold text-slate-900">Estimated Service End</span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                  {serviceEndFormatted}
                </span>
                <span className="font-mono text-[11px] text-slate-600 font-semibold">
                  ({hasSections && 'Activity time: '}{totalDurationFormatted})
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Single Card Focus Edit Screen View (Isolated Card Focus) */}
      {mounted && editingCardIndex !== null && processedRows[editingCardIndex] && createPortal(
        <div className="fixed inset-0 z-[9999] overflow-y-auto bg-slate-900/70 p-3 sm:p-6 flex flex-col items-center justify-center backdrop-blur-xs touch-auto">
          <div className="relative w-full max-w-xl rounded-2xl bg-white p-4 sm:p-6 shadow-2xl border border-slate-200 flex flex-col gap-4 my-auto max-h-[90vh]">
            {/* Header with Save Card Button */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Card #{editingCardIndex + 1}</h3>
                <span className="font-mono text-xs font-semibold text-blue-700">
                  {editingSection ? (
                    ['Section heading', setTimeText(editingSection, serviceStartMinutes)].filter(Boolean).join(' · ')
                  ) : (
                    <>
                      {processedRows[editingCardIndex].calculatedStart} - {processedRows[editingCardIndex].calculatedEnd}
                      {processedRows[editingCardIndex].formattedDuration ? ` (${processedRows[editingCardIndex].formattedDuration})` : ''}
                    </>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCardIndex(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer touch-manipulation"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveCard(editingCardIndex)}
                  className="rounded-lg bg-pink-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-pink-800 cursor-pointer shadow-xs touch-manipulation"
                >
                  Save Card
                </button>
              </div>
            </div>

            {/* Form showing all interactive fields to edit for this card */}
            <div className="flex flex-col gap-3.5 text-xs overflow-y-auto pr-1 flex-1">
              {/* Segment Duration. A section heading has none to type. */}
              {!editingSection && <div className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <label className="font-bold text-slate-700 text-xs uppercase tracking-wider text-[10px]">
                  Segment Duration (HH:MM:SS)
                </label>
                <div className="flex items-center gap-2 mt-0.5">
                  <input
                    type="text"
                    disabled={readOnly}
                    value={cardDurationDraft}
                    onChange={(e) => setCardDurationDraft(e.target.value)}
                    onBlur={handleCommitCardDurationDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        handleCommitCardDurationDraft();
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder="00:05:00"
                    className="w-28 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900 focus:border-slate-800 focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-slate-500">hh:mm:ss</span>
                </div>
              </div>}

              {/* Activity Title & Music Toggle */}
              <div className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 text-xs">Activity Title</label>
                  {(!editingSection || musicCellMap[String(processedRows[editingCardIndex].id)]) && <button
                    type="button"
                    onClick={() => {
                      const targetId = processedRows[editingCardIndex].id;
                      const musicCellId = String(targetId);
                      const turningOff = !!musicCellMap[musicCellId];
                      setMusicCellMap((prev) => ({ ...prev, [musicCellId]: !prev[musicCellId] }));
                      setItems((previous) => {
                        const updated = [...previous];
                        const idx = updated.findIndex((it) => it.id === targetId);
                        if (idx !== -1) {
                          updated[idx] = { ...updated[idx], songItemId: turningOff ? null : 0 };
                        }
                        return updated;
                      });
                      setIsDirty(true);
                    }}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer touch-manipulation ${
                      musicCellMap[String(processedRows[editingCardIndex].id)]
                        ? 'bg-slate-900 text-white font-bold'
                        : 'bg-slate-200 text-slate-700 hover:bg-slate-300 hover:text-slate-900'
                    }`}
                  >
                    <HiMusicalNote className="h-3 w-3" />
                    {musicCellMap[String(processedRows[editingCardIndex].id)] ? 'Music Segment' : 'Mark Music'}
                  </button>}
                </div>
                <div className="mt-0.5">
                  {musicCellMap[String(processedRows[editingCardIndex].id)] ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSongModalState({
                          isOpen: true,
                          rowId: processedRows[editingCardIndex].id,
                          initialValue: cardTitleDraft || processedRows[editingCardIndex].attributeValues?.ACTIVITYTITLE || processedRows[editingCardIndex].title || '',
                          initialSongItemId: processedRows[editingCardIndex].songItemId ?? null,
                          readOnly,
                        });
                      }}
                      className="w-full flex items-center justify-between rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 hover:border-slate-400 transition-all shadow-2xs cursor-pointer touch-manipulation text-left"
                    >
                      <div className="flex items-center gap-2 truncate pr-2">
                        <HiMusicalNote className="h-4 w-4 text-slate-700 shrink-0" />
                        <span className="truncate">
                          {htmlToPlainText(cardTitleDraft || processedRows[editingCardIndex].attributeValues?.ACTIVITYTITLE || processedRows[editingCardIndex].title || '') || 'Click to Select Song & Key...'}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-lg shadow-2xs shrink-0">
                        Select Song ↗
                      </span>
                    </button>
                  ) : (
                    <input
                      type="text"
                      disabled={readOnly}
                      value={cardTitleDraft}
                      onChange={(e) => setCardTitleDraft(e.target.value)}
                      onBlur={handleCommitCardTitleDraft}
                      placeholder="Enter activity title..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-slate-800 focus:ring-2 focus:ring-slate-800 focus:outline-none"
                    />
                  )}
                </div>
              </div>

              {/* All Dynamic Attribute Fields (Person columns sorted topmost) */}
              {sortedAttrCols.map((col) => {
                const val = readRunsheetCellValue(processedRows[editingCardIndex], col.key);
                const isPerson = isPersonColumn(col);

                return (
                  <div key={col.id} className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <label className="font-bold text-slate-700 text-xs uppercase tracking-wider text-[10px]">{col.name}</label>
                    <div className="mt-0.5">
                      {isPerson ? (
                        <PeopleSearchDropdown
                          initialValue={val}
                          onSelectPerson={(selectedName) =>
                            handleAttrValueChange(processedRows[editingCardIndex].id, col.key, selectedName)
                          }
                          onClose={() => {}}
                        />
                      ) : (
                        <textarea
                          rows={2}
                          disabled={readOnly}
                          value={cardAttrDrafts[col.key] ?? htmlToPlainText(val)}
                          onChange={(e) => setCardAttrDrafts((previous) => ({ ...previous, [col.key]: e.target.value }))}
                          onBlur={() => handleCommitCardAttrDraft(col.key)}
                          placeholder={`Enter ${col.name.toLowerCase()}...`}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-slate-800 focus:ring-2 focus:ring-slate-800 focus:outline-none resize-y min-h-[60px]"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Action Bar */}
            <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  handleDeleteRow(processedRows[editingCardIndex].id);
                  setEditingCardIndex(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer touch-manipulation"
              >
                <HiTrash className="h-4 w-4 text-rose-600" />
                <span>Delete Segment</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCardIndex(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer touch-manipulation"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveCard(editingCardIndex)}
                  className="rounded-lg bg-pink-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-pink-800 cursor-pointer shadow-xs touch-manipulation"
                >
                  Save Card
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      <SongDetailModal
        isOpen={songModalState.isOpen}
        initialValue={songModalState.initialValue}
        initialSongItemId={songModalState.initialSongItemId}
        readOnly={songModalState.readOnly}
        onSelectSong={(formattedSong, songItemId) => {
          if (songModalState.rowId != null) {
            handleSelectSong(songModalState.rowId, formattedSong, songItemId);
            if (editingCardIndex !== null && processedRows[editingCardIndex]?.id === songModalState.rowId) {
              setCardTitleDraft(formattedSong);
            }
          }
        }}
        onClose={() => setSongModalState({ isOpen: false })}
      />
      </div>
    </div>
  );
}
