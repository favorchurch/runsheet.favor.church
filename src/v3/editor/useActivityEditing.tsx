'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SONG_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { BulkGrid } from '@/v3/bulk/BulkGrid';
import { rowMarks, summarize, type FieldSaveTransport, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, isLocalValueCurrent, storedValue } from '@/v3/sync/overlay';
import { SyncChip } from '@/v3/sync/SyncChip';
import { useFieldSync } from '@/v3/sync/useFieldSync';
import type { PendingWork } from '@/v3/live-edit/finishMessage';
import type { ServiceWorkspaceProps, WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { useOnline } from '@/v3/workspace/useOnline';
import { ActivityEditor } from './ActivityEditor';
import type { MorphPose } from './morph';
import type { EditorServices } from './types';

/**
 * What a fixture screen that cannot reach this hook's options supplies (the R7 People scenes): Rock lookups, used when
 * the options name none, and rows laid over the plan's as a saved plan would hold them (so the header says what the
 * reference says: nothing was just saved).
 */
export interface EditingFixture {
  services?: EditorServices;
  seed?: (rows: PlanActivity[]) => PlanActivity[];
  save?: FieldSaveTransport;
  edits?: Array<{ itemId: number; field: string; value: string; loaded?: string }>;
}
export const EditingFixtureContext = createContext<EditingFixture | undefined>(undefined);

export interface UseActivityEditingOptions {
  plan: ServicePlan;
  save: FieldSaveTransport;
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  /** Time of the last confirmed save when the plan loaded, e.g. "9:46 AM". */
  savedAt?: string;
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  services?: EditorServices;
  debounceMs?: number;
  /** Fixtures and deep links: start in bulk edit, with an activity open, or with values typed. */
  initial?: {
    layout?: WorkspaceLayout;
    editingId?: number;
    /** Gallery: show the editor frozen part-way through opening or closing (MG-32, MG-34). */
    pose?: MorphPose;
    edits?: Array<{ itemId: number; field: string; value: string }>;
  };
}

export type ActivityEditingProps = Pick<
  ServiceWorkspaceProps,
  | 'sync'
  | 'rowSync'
  | 'layout'
  | 'onLayoutChange'
  | 'renderBulk'
  | 'overlay'
  | 'onRowsChange'
  | 'fieldSync'
  | 'initialEditingId'
  | 'renderEditor'
  | 'songs'
  | 'pending'
  | 'flushSaves'
>;

/** T21: what Finish editing reports as still on its way (SPEC 13.4). Nothing here is ever dropped. */
export function pendingWork(snapshot: FieldSyncSnapshot): PendingWork {
  const summary = summarize(snapshot);
  switch (summary.kind) {
    case 'saved':
      return { kind: 'saved' };
    case 'offline':
      return { kind: 'offline', count: summary.waiting };
    case 'saving': {
      // Nothing failed or waits for a decision (those win the summary), so every unsaved field is on its way.
      let count = 0;
      for (const entry of snapshot.entries.values()) if (entry.state !== 'saved') count += 1;
      return { kind: 'saving', count };
    }
    default:
      return { kind: summary.kind, count: summary.count };
  }
}

/** Songs per activity as shown: a song changed here is named before the plan reloads. */
function shownSongs(
  plan: Pick<ServicePlan, 'activities' | 'columns'>,
  base: Readonly<Record<number, readonly WorkspaceSong[]>>,
  snapshot: FieldSyncSnapshot,
  seen: ReadonlyMap<string, WorkspaceSong>,
  rows: readonly PlanActivity[],
): Record<number, WorkspaceSong[]> {
  const detailKey = detailColumnKey(plan.columns);
  const songs: Record<number, WorkspaceSong[]> = {};
  for (const [id, list] of Object.entries(base)) songs[Number(id)] = [...list];
  for (const entry of snapshot.entries.values()) {
    if (entry.field !== SONG_FIELD_KEY) continue;
    const activity = plan.activities.find((a) => a.id === entry.itemId);
    const baseSong = base[entry.itemId]?.[0];
    const current =
      !activity ||
      isLocalValueCurrent(entry, activity, detailKey) ||
      (activity.songItemId === null && baseSong !== undefined && String(baseSong.id) === entry.loaded);
    if (!current) continue;
    // Same rule as the overlay: only a positive whole id names a song, so a malformed value taken
    // from Rock (Use theirs) shows no song rather than a card the timeline does not have.
    const id = Number(entry.value);
    if (!entry.value || !Number.isSafeInteger(id) || id <= 0) {
      songs[entry.itemId] = [];
      continue;
    }
    songs[entry.itemId] = [seen.get(entry.value) ?? { id: entry.value, title: 'Song from the library' }];
  }
  // A row brought back under a new id has no songs from the plan until it reloads.
  for (const row of rows) {
    const known = row.songItemId === null || row.id in songs ? undefined : seen.get(String(row.songItemId));
    if (known) songs[row.id] = [known];
  }
  return songs;
}

/**
 * The songs of an editing host, live or offline. Every title seen in this visit is remembered, so a song
 * taken back, put back or restored with its activity is still named (issue 307).
 */
export function useShownSongs(
  plan: Pick<ServicePlan, 'activities' | 'columns'>,
  base: Readonly<Record<number, readonly WorkspaceSong[]>> | undefined,
  snapshot: FieldSyncSnapshot,
) {
  const [seen] = useState(() => new Map<string, WorkspaceSong>());
  const [picked, setPicked] = useState<WorkspaceSong>();
  /** The workspace's rows, which hold a restored activity before the plan does. */
  const [rows, setRows] = useState<readonly PlanActivity[]>([]);
  const songs = useMemo(() => {
    for (const list of Object.values(base ?? {})) for (const song of list) seen.set(String(song.id), song);
    if (picked) seen.set(String(picked.id), picked);
    return shownSongs(plan, base ?? {}, snapshot, seen, rows);
  }, [plan, base, snapshot, picked, rows, seen]);
  const onSongPicked = useCallback(
    (song: WorkspaceSong) => {
      seen.set(String(song.id), song);
      setPicked(song);
    },
    [seen],
  );
  return { songs, onSongPicked, onRows: setRows };
}

/**
 * Everything the service workspace needs for editing (SPEC "Editing", "Sync states"): one save engine
 * shared by the activity editor and the bulk grid, the header save chip, row marks, the local values
 * laid over the timeline, and the layout the workspace bar's Timeline / Bulk edit switch shows
 * (revision 6: every width). Returns nothing for people who cannot edit, so their workspace is unchanged.
 */
export function useActivityEditing(options: UseActivityEditingOptions): ActivityEditingProps {
  const { plan, initial } = options;
  const fixture = useContext(EditingFixtureContext);
  const services = options.services ?? fixture?.services;
  const seed = fixture?.seed;
  const save = fixture?.save ?? options.save;
  const browserOnline = useOnline();
  const online = options.offline === undefined ? browserOnline : !options.offline;
  const { sync, snapshot } = useFieldSync({ save, online, debounceMs: options.debounceMs });
  const [mode, setMode] = useState<WorkspaceLayout>(initial?.layout ?? 'timeline');
  const shownRef = useRef<PlanActivity[]>(plan.activities);

  // The editor and grid styles load with the editing feature (the route page only loads the workspace's).
  useEffect(() => {
    import('./styles').catch(() => undefined);
  }, []);

  const initialEdits = useRef(fixture?.edits ?? initial?.edits);
  useEffect(() => {
    const edits = initialEdits.current;
    initialEdits.current = undefined;
    if (!edits) return;
    for (const edit of edits) {
      const activity = plan.activities.find((a) => a.id === edit.itemId);
      const loaded =
        'loaded' in edit && typeof edit.loaded === 'string'
          ? edit.loaded
          : activity
            ? storedValue(activity, edit.field, detailColumnKey(plan.columns))
            : '';
      sync.edit(edit.itemId, edit.field, edit.value, loaded);
    }
    sync.flush();
  }, [plan.activities, plan.columns, sync]);

  // A reload that shows a confirmed field past its loaded value ends that local value, so a later
  // revert by someone else (back to the loaded value) shows instead of our stale one.
  useEffect(() => {
    const detailKey = detailColumnKey(plan.columns);
    const byId = new Map(plan.activities.map((a) => [a.id, a]));
    sync.settle((entry) => {
      const activity = byId.get(entry.itemId);
      if (activity === undefined) return false;
      const loaded =
        storedValue(activity, entry.field, detailKey) ||
        (entry.field === SONG_FIELD_KEY && options.songs?.[entry.itemId]?.[0] ? String(options.songs[entry.itemId][0].id) : '');
      return loaded !== entry.loaded;
    });
  }, [plan.activities, plan.columns, options.songs, sync]);

  const { serviceStartMinutes, columns } = plan;
  const overlay = useCallback(
    (rows: PlanActivity[]) => {
      const shown = applyLocalEdits(seed ? seed([...rows]) : rows, snapshot, { serviceStartMinutes, columns });
      // The editor reads the same rows for the ripple, in the same render.
      shownRef.current = shown;
      return shown;
    },
    [snapshot, serviceStartMinutes, columns, seed],
  );
  const { songs, onSongPicked, onRows } = useShownSongs(plan, options.songs, snapshot);
  const onRowsChange = useCallback(
    (rows: readonly PlanActivity[]) => {
      sync.retain(new Set(rows.map((row) => row.id)));
      onRows(rows);
    },
    [sync, onRows],
  );
  const rowSync = useMemo(() => rowMarks(snapshot), [snapshot]);

  // #305: view-only people get the table layout with editing off; songs still show (issue 351 S3).
  if (!plan.canEdit) {
    return {
      layout: mode,
      onLayoutChange: setMode,
      songs,
      renderBulk: (rows) => <BulkGrid rows={rows} plan={plan} snapshot={snapshot} sync={sync} songs={songs} readOnly />,
    };
  }

  const renderEditor = (activity: PlanActivity, close: () => void): ReactNode => (
    <ActivityEditor
      activity={activity}
      rows={shownRef.current}
      plan={plan}
      snapshot={snapshot}
      sync={sync}
      online={online}
      songs={songs[activity.id] ?? []}
      services={services}
      onSongPicked={onSongPicked}
      onClose={close}
      pose={activity.id === initial?.editingId ? initial?.pose : undefined}
    />
  );

  return {
    sync: <SyncChip summary={summarize(snapshot)} savedAt={options.savedAt} onRetry={() => sync.retry()} />,
    rowSync,
    overlay,
    onRowsChange,
    fieldSync: sync,
    songs,
    // Bulk edit on every width (SPEC 13.5).
    layout: mode,
    onLayoutChange: setMode,
    pending: pendingWork(snapshot),
    // T21: sends values still in their typing pause before the workspace changes service.
    flushSaves: () => sync.flush(),
    initialEditingId: initial?.editingId,
    renderEditor,
    renderBulk: (rows, controls) => (
      <BulkGrid
        rows={rows}
        plan={plan}
        snapshot={snapshot}
        sync={sync}
        onAddActivity={controls.readOnly ? undefined : controls.addActivity}
        busy={controls.busy}
        readOnly={controls.readOnly}
        searchPeople={services?.searchPeople}
        searchSongs={services?.searchSongs}
        onSongPicked={onSongPicked}
        rowOps={controls.readOnly ? undefined : controls.rows}
        songs={songs}
      />
    ),
  };
}
