import type {
  ActivityActionResult,
  ActivitySnapshot,
  DeleteActivityResult,
  MoveDirection,
} from '@/lib/v3/plan/types';

/** A song shown on an activity: title, then key and BPM when Rock has them. */
export interface WorkspaceSong {
  id: number | string;
  title: string;
  key?: string;
  bpm?: string | number;
}

/** One change someone else made since the viewer last opened the service. */
export interface WorkspaceChange {
  /** The activity it touched, when it touched one that is still in the plan. */
  itemId?: number;
  /** Activity title as it reads now. */
  title: string;
  /** What changed, e.g. "Detail updated" or "Starts 10:29 AM, was 10:26 AM". */
  text: string;
  /** Relative time, e.g. "12 min ago". */
  when: string;
  by?: string;
  /** A start time that moved because of another change: shown without "Changed ... :". */
  shift?: boolean;
}

export interface WorkspaceChanges {
  items: WorkspaceChange[];
  /** Relative time of the newest change, e.g. "12 min ago". */
  latest: string;
  onMarkSeen?: () => void;
}

/**
 * Structural plan writes the timeline offers to editors. The real route binds the V3 plan server
 * actions to the channel; fixtures pass in-memory stand-ins. Every call is authorized on the server.
 */
export interface WorkspaceActions {
  addActivity(input: { afterItemId: number | null; title: string; durationMinutes?: number }): Promise<ActivityActionResult>;
  moveActivity(input: { itemId: number; direction: MoveDirection }): Promise<ActivityActionResult>;
  duplicateActivity(input: { itemId: number }): Promise<ActivityActionResult>;
  deleteActivity(input: { itemId: number }): Promise<DeleteActivityResult>;
  restoreActivity(input: { snapshot: ActivitySnapshot }): Promise<ActivityActionResult>;
  /** Reloads the plan from Rock after a structural change landed. */
  refresh?(): void;
}
