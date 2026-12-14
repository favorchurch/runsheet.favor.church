'use client';

import { ListBulletIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SONG_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { BulkGrid } from '@/v3/bulk/BulkGrid';
import { rowMarks, summarize, type FieldSaveTransport, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, isLocalValueCurrent, storedValue } from '@/v3/sync/overlay';
import { SyncChip } from '@/v3/sync/SyncChip';
import { useFieldSync } from '@/v3/sync/useFieldSync';
import { SegmentedSwitch } from '@/v3/ui';
import type { ServiceWorkspaceProps, WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { useOnline } from '@/v3/workspace/useOnline';
import { ActivityEditor } from './ActivityEditor';
import type { EditorServices } from './types';

/** Bulk edit is offered at this width and up (SPEC section 4). */
export const BULK_MIN_WIDTH = 900;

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
    edits?: Array<{ itemId: number; field: string; value: string }>;
  };
}

export type ActivityEditingProps = Pick<
  ServiceWorkspaceProps,
  'sync' | 'rowSync' | 'layout' | 'renderBulk' | 'overlay' | 'onRowsChange' | 'initialEditingId' | 'renderEditor' | 'headerTools' | 'songs'
>;

function subscribeResize(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(`(min-width: ${BULK_MIN_WIDTH}px)`);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True at 900 and up. Server render and browsers without matchMedia read as narrow and wide. */
function useWide(): boolean {
  return useSyncExternalStore(
    subscribeResize,
    () => typeof window.matchMedia !== 'function' || window.matchMedia(`(min-width: ${BULK_MIN_WIDTH}px)`).matches,
    () => false,
  );
}

/** Songs per activity as shown: a song changed here is named before the plan reloads. */
function shownSongs(
  plan: Pick<ServicePlan, 'activities' | 'columns'>,
  base: Readonly<Record<number, readonly WorkspaceSong[]>>,
  snapshot: FieldSyncSnapshot,
  picked: Readonly<Record<string, WorkspaceSong>>,
): Record<number, WorkspaceSong[]> {
  const detailKey = detailColumnKey(plan.columns);
  const songs: Record<number, WorkspaceSong[]> = {};
  for (const [id, list] of Object.entries(base)) songs[Number(id)] = [...list];
  for (const entry of snapshot.entries.values()) {
    if (entry.field !== SONG_FIELD_KEY) continue;
    const activity = plan.activities.find((a) => a.id === entry.itemId);
    if (activity && !isLocalValueCurrent(entry, activity, detailKey)) continue;
    // Same rule as the overlay: only a positive whole id names a song, so a malformed value taken
    // from Rock (Use theirs) shows no song rather than a card the timeline does not have.
    const id = Number(entry.value);
    if (!entry.value || !Number.isSafeInteger(id) || id <= 0) {
      songs[entry.itemId] = [];
      continue;
    }
    const known = picked[entry.value] ?? base[entry.itemId]?.find((song) => String(song.id) === entry.value);
    songs[entry.itemId] = [known ?? { id: entry.value, title: 'Song from the library' }];
  }
  return songs;
}

/**
 * Everything the service workspace needs for editing (SPEC "Editing", "Sync states"): one save engine
 * shared by the activity editor and the bulk grid, the header save chip, row marks, the local values
 * laid over the timeline, and the Timeline / Bulk edit switch at 900 and up. Returns nothing for
 * people who cannot edit, so their workspace is unchanged.
 */
export function useActivityEditing(options: UseActivityEditingOptions): ActivityEditingProps {
  const { plan, services, initial } = options;
  const browserOnline = useOnline();
  const online = options.offline === undefined ? browserOnline : !options.offline;
  const { sync, snapshot } = useFieldSync({ save: options.save, online, debounceMs: options.debounceMs });
  const wide = useWide();
  const [mode, setMode] = useState<WorkspaceLayout>(initial?.layout ?? 'timeline');
  const [picked, setPicked] = useState<Record<string, WorkspaceSong>>({});
  const shownRef = useRef<PlanActivity[]>(plan.activities);

  // The editor and grid styles load with the editing feature (the route page only loads the workspace's).
  useEffect(() => {
    import('./styles').catch(() => undefined);
  }, []);

  const initialEdits = useRef(initial?.edits);
  useEffect(() => {
    const edits = initialEdits.current;
    initialEdits.current = undefined;
    if (!edits) return;
    for (const { itemId, field, value } of edits) {
      const activity = plan.activities.find((a) => a.id === itemId);
      sync.edit(itemId, field, value, activity ? storedValue(activity, field, detailColumnKey(plan.columns)) : '');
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
      return activity !== undefined && storedValue(activity, entry.field, detailKey) !== entry.loaded;
    });
  }, [plan.activities, plan.columns, sync]);

  const { serviceStartMinutes, columns } = plan;
  const overlay = useCallback(
    (rows: PlanActivity[]) => {
      const shown = applyLocalEdits(rows, snapshot, { serviceStartMinutes, columns });
      // The editor reads the same rows for the ripple, in the same render.
      shownRef.current = shown;
      return shown;
    },
    [snapshot, serviceStartMinutes, columns],
  );
  const onRowsChange = useCallback((rows: readonly PlanActivity[]) => sync.retain(new Set(rows.map((row) => row.id))), [sync]);
  const rowSync = useMemo(() => rowMarks(snapshot), [snapshot]);
  const songs = useMemo(() => shownSongs(plan, options.songs ?? {}, snapshot, picked), [plan, options.songs, snapshot, picked]);

  if (!plan.canEdit) return {};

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
      onSongPicked={(song) => setPicked((prev) => ({ ...prev, [String(song.id)]: song }))}
      onClose={close}
    />
  );

  return {
    sync: <SyncChip summary={summarize(snapshot)} savedAt={options.savedAt} onRetry={() => sync.retry()} />,
    rowSync,
    overlay,
    onRowsChange,
    songs,
    layout: wide ? mode : 'timeline',
    initialEditingId: initial?.editingId,
    renderEditor,
    renderBulk: (rows, controls) => (
      <BulkGrid rows={rows} plan={plan} snapshot={snapshot} sync={sync} onAddActivity={controls.addActivity} busy={controls.busy} />
    ),
    headerTools: (
      <div className="v3-ed-switch">
        <SegmentedSwitch<WorkspaceLayout>
          label="Workspace layout"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'timeline', label: 'Timeline', icon: <ListBulletIcon aria-hidden="true" className="v3-ic" /> },
            { value: 'bulk', label: 'Bulk edit', icon: <TableCellsIcon aria-hidden="true" className="v3-ic" /> },
          ]}
        />
      </div>
    ),
  };
}
