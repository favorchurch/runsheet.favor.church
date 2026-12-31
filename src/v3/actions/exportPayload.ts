import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { toServicePlanExport } from '@/lib/v3/plan/exportPayload';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { PlanActivity, PlanColumn, ServicePlan, ServicePlanExport } from '@/lib/v3/plan/types';
import { matchesTeamView, teamView, type TeamViewId } from '@/v3/workspace/model';
import { computePlanPlatformRoles, type PlatformRole } from '@/lib/v3/plan/platformRoles';
import { DETAIL_KEYS, plainText } from './fieldModel';

export interface ExportOptions {
  /** The team view the PDF is cut for. */
  view: TeamViewId;
  includeKeyRoles: boolean;
}

/** Everything the PDF is built from. Preacher notes are not a member of it, by construction. */
export interface ExportPayload {
  plan: ServicePlanExport;
  view: { id: TeamViewId; label: string };
  includeKeyRoles: boolean;
  /** Huddle, MC, Preacher and wrap-up people, read before the view cut. Empty unless key roles are included. */
  platformRoles: PlatformRole[];
}

/** Columns a view puts on the page: all of them, the people columns and detail, or one team's note. */
function viewColumns(columns: readonly PlanColumn[], view: TeamViewId): PlanColumn[] {
  if (view === 'all') return [...columns];
  if (view === 'platform') return columns.filter((col) => col.kind === 'person' || DETAIL_KEYS.includes(col.key));
  const selectedView = teamView(view);
  return columns.filter((col) => matchesTeamView(col.key, selectedView));
}

function cutActivity(activity: PlanActivity, keep: ReadonlySet<string>): PlanActivity {
  const kept = (key: string) => keep.has(key);
  const hasDetailColumn = [...keep].some((key) => DETAIL_KEYS.includes(key));
  return {
    ...activity,
    detail: hasDetailColumn ? activity.detail : '',
    people: activity.people.filter((cell) => kept(cell.key)),
    teamNotes: activity.teamNotes.filter((note) => kept(note.key)),
    fields: Object.fromEntries(
      Object.entries(activity.fields).filter(
        ([key]) => key === 'ACTIVITYTITLE' || key === 'DURATION' || key === 'SONGITEMID' || key === SONG_KEYS_FIELD_KEY || kept(key),
      ),
    ),
  };
}

/**
 * Builds the export payload for a team view (SPEC "Views", "Other capabilities kept": Export PDF
 * with the team view and key roles, never preacher notes). Starts from toServicePlanExport, which
 * copies the plan field by field and so cannot carry preacher notes, then removes any column whose
 * key is a restricted preacher note field, keeps only the columns the view shows, and drops the key
 * roles unless asked for.
 */
export function buildExportPayload(plan: ServicePlan, options: ExportOptions): ExportPayload {
  const exported = toServicePlanExport(plan);
  const allowed = exported.columns.filter((col) => !isRestrictedPreacherNoteField(col.key));
  const columns = viewColumns(allowed, options.view);
  const keep = new Set(columns.map((col) => col.key));
  const view = teamView(options.view);
  return {
    plan: {
      ...exported,
      columns,
      activities: exported.activities.map((activity) => cutActivity(activity, keep)),
      keyRoles: options.includeKeyRoles ? exported.keyRoles : [],
    },
    view: { id: view.id, label: view.label },
    includeKeyRoles: options.includeKeyRoles,
    platformRoles: options.includeKeyRoles ? computePlanPlatformRoles(exported.activities, plainText) : [],
  };
}
