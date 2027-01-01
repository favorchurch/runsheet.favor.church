import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PreacherNote } from '@/types/PreacherNotes';
import type { SectionTiming } from './sections';

/** How a plan field is stored and validated. */
export type PlanFieldKind = 'title' | 'duration' | 'song' | 'songKeys' | 'person' | 'richText' | 'section';

/** Canonical Rock attribute keys for the fields every runsheet has. */
export const TITLE_FIELD_KEY = 'ACTIVITYTITLE';
export const DURATION_FIELD_KEY = 'DURATION';
export const SONG_FIELD_KEY = 'SONGITEMID';

export interface PlanColumn {
  key: string;
  name: string;
  kind: Extract<PlanFieldKind, 'person' | 'richText'>;
}

export interface PlanPeopleCell {
  key: string;
  label: string;
  names: string[];
}

export interface PlanTeamNote {
  key: string;
  label: string;
  /** Stored rich-text HTML. */
  value: string;
}

export interface PlanActivity {
  id: number;
  order: number;
  /** Rich-text title as stored in ACTIVITYTITLE. */
  title: string;
  /** Plain-text title for labels and summaries. */
  titleText: string;
  durationMinutes: number;
  /** Minutes past midnight, campus-local. */
  plannedStartMinutes: number;
  plannedEndMinutes: number;
  /** When the live mark leaves the row, set only when that is before plannedEndMinutes (see walkRows). */
  liveEndMinutes?: number;
  /** Set on a section heading, which takes no time: its durationMinutes is 0. */
  section?: SectionTiming;
  songItemId: number | null;
  /** The keys the song is played in for this service, as stored: "Bb-B". Set only when a key is stored. */
  songKeys?: string;
  /**
   * What ties the row to the same row of the day's other services, for a row that is made again. Only for a
   * caller who may edit; no field of the row, so it is never compared or shown.
   */
  siblingKey?: string;
  /**
   * Marked as music with no song picked (Rock's song "0", which `songItemId` and `fields` read as none), for a
   * row that is made again. As `siblingKey`: only for a caller who may edit, never compared or shown.
   */
  unpickedMusic?: true;
  detail: string;
  people: PlanPeopleCell[];
  teamNotes: PlanTeamNote[];
  /**
   * The value of every editable field as loaded, keyed by canonical field key.
   * Clients send these back as `baseValue` so saveField can detect a concurrent edit.
   */
  fields: Record<string, string>;
}

export type KeyRoleState = 'linked' | 'not-linked' | 'unavailable';

export interface PlanKeyRole {
  role: string;
  state: KeyRoleState;
  /** Comma-separated names: from Rock when linked, the stored runsheet value otherwise. */
  value: string;
  /** This role's team in Rock's Group Scheduler, for this service. Only on a linked role. */
  rosterUrl?: string;
  /** Who Rock has on a linked role, for their pictures. Never exported, shared or stored offline. */
  people?: KeyRolePerson[];
}

export interface ServicePlan {
  channelId: number;
  name: string;
  /** A template's own name, as the Templates list shows it. */
  templateName?: string;
  subtitle: string;
  /** The start clock as stored (or derived from the title), e.g. `9:00:00 AM`. */
  serviceStart: string;
  serviceStartMinutes: number;
  plannedEndMinutes: number;
  canEdit: boolean;
  /** Set when Rock has the SECTION field, so sections can be made and changed. */
  sectionsEnabled?: true;
  /** Set when Rock has the SONGKEYS field, so keys can be set and changed. */
  songKeysEnabled?: true;
  columns: PlanColumn[];
  activities: PlanActivity[];
  keyRoles: PlanKeyRole[];
  /** Rock's Group Scheduler for this service across the linked teams. Never exported or shared. */
  rosterUrl?: string;
  /** Present only for people entitled to restricted preacher notes. */
  preacherNotes?: PreacherNote[];
  loadedAt: string;
  /** How old the names from Rock's roster were when the server answered. See rosterAge.ts. Never stored offline. */
  rosterAgeMs?: number;
  /** The roster or the preacher notes could not be read, so this answer is not loaded ahead. Never stored offline. */
  readIncomplete?: true;
}

/** What may leave the app in an export or share: never preacher notes. */
export type ServicePlanExport = Omit<ServicePlan, 'preacherNotes' | 'canEdit' | 'rosterUrl' | 'keyRoles' | 'rosterAgeMs' | 'readIncomplete'> & {
  keyRoles: Omit<PlanKeyRole, 'rosterUrl' | 'people'>[];
};

export interface RippleResult {
  itemId: number;
  newStartMinutes: number;
  newEndMinutes: number;
  /** Later activities whose planned start changes. */
  movedCount: number;
  newPlannedEndMinutes: number;
  /** New duration minus old duration. */
  deltaMinutes: number;
}

/** `conflict`: the runsheet changed since an offline structural op was made, so it was not applied. */
export type PlanFailureReason = 'unauthorized' | 'invalid' | 'not-found' | 'rejected' | 'rock-error' | 'conflict';

export interface PlanHistoryOutcome {
  recorded: boolean;
  revision?: number | null;
  /** Why nothing was recorded: no store configured, the store failed, or nothing changed. */
  reason?: 'unconfigured' | 'error' | 'unchanged';
}

export interface LastEditor {
  personId: number;
  displayName: string;
  changedAt: string;
}

export interface SaveFieldInput {
  channelId: number;
  itemId: number;
  field: string;
  /** The value the client loaded (from `PlanActivity.fields`); null for an empty field. */
  baseValue: string | null;
  value: string;
  /** Song this key was set for, when supplied. */
  songItemId?: number | null;
  /** Version history is putting an older value back: see validateFieldValue. */
  restoring?: boolean;
}

export type PlanActionFailure = { status: 'failed'; error: string; reason: PlanFailureReason };

export type SaveFieldResult =
  | { status: 'saved'; itemId: number; field: string; value: string; history: PlanHistoryOutcome }
  | { status: 'conflict'; itemId: number; field: string; theirs: string; by: LastEditor | null }
  | PlanActionFailure;

/** Everything needed to recreate a deleted activity (Undo). */
export interface ActivitySnapshot {
  title: string;
  durationMinutes: number;
  /** 0: music with no song picked. Null: not music. */
  songItemId: number | null;
  attributeValues: Record<string, string>;
  /** The row that preceded it, or null when it was first. */
  afterItemId: number | null;
  /** Zero-based position among the runsheet's rows when deleted, used if afterItemId is gone. */
  position: number;
  /** Set when a version restore had recreated this activity: the apply-point and the activity it came from. */
  restoredFrom?: { point: number; itemId: number };
}

export type ActivityActionResult =
  | { status: 'saved'; itemId: number; history: PlanHistoryOutcome }
  | PlanActionFailure;

export type DeleteActivityResult =
  | { status: 'saved'; itemId: number; restore: ActivitySnapshot; history: PlanHistoryOutcome }
  | PlanActionFailure;

export type MoveDirection = 'up' | 'down';

/** Offline ops refer to rows created earlier in the same batch by their client id. */
export type OfflineItemRef = number | string;

export type OfflineOp =
  | { opId: string; kind: 'saveField'; itemId: OfflineItemRef; field: string; baseValue: string | null; value: string }
  | { opId: string; kind: 'add'; clientId?: string; afterItemId: OfflineItemRef | null; title: string; durationMinutes?: number }
  | {
      opId: string;
      kind: 'move';
      itemId: OfflineItemRef;
      direction: MoveDirection;
      /** The activity directly above this one when the move was made (null: it was first). */
      baseAfterItemId?: OfflineItemRef | null;
    }
  | { opId: string; kind: 'duplicate'; clientId?: string; itemId: OfflineItemRef }
  | { opId: string; kind: 'delete'; itemId: OfflineItemRef };

export interface OfflineOpResult {
  opId: string;
  result: SaveFieldResult | ActivityActionResult | DeleteActivityResult;
}

export interface ApplyOfflineBatchResult {
  success: boolean;
  error?: string;
  results: OfflineOpResult[];
}
