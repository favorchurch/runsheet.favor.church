import { canonicalFieldKey, fieldValuesEqual, resolveFieldKind } from '@/lib/v3/plan/fields';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import { TITLE_FIELD_KEY, type PlanFieldKind, type SaveFieldInput, type ServicePlan } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { matchTitle, planFieldValues, plainText, type PlanFieldValue } from './fieldModel';
import type { ServiceActionsApi, ServiceOption } from './types';

/** One change made in this service that can be copied to its siblings. */
export interface CopyCandidate {
  /** "itemId:FIELDKEY": one candidate per activity field however many times it was edited. */
  id: string;
  itemId: number;
  /** The activity as it is matched in other services: its title before this change. */
  matchTitle: string;
  /** Which of several activities with the same title this is (0 for the first). */
  occurrence: number;
  fieldKey: string;
  fieldKind: PlanFieldKind;
  fieldLabel: string;
  /** The stored value before the first recent change. */
  before: string;
  /** The stored value now, read from the plan and not from the change log (the log truncates long values). */
  after: string;
  /** "Sermon: duration 45 min". */
  summary: string;
  /** Person assignments belong to one service, so they start unticked. */
  defaultSelected: boolean;
}

function sameValue(field: Pick<PlanFieldValue, 'kind' | 'raw' | 'text'>, other: string): boolean {
  if (field.kind === 'duration' || field.kind === 'song') return fieldValuesEqual(field.kind, field.raw, other);
  if (field.kind === 'person') return field.text === other.split(',').map((name) => name.split('|')[0].trim()).filter(Boolean).join(', ');
  return field.text === plainText(other);
}

function summarize(activityTitle: string, field: PlanFieldValue, beforeTitle: string): string {
  switch (field.kind) {
    case 'title':
      return `${beforeTitle || 'Activity'}: title "${field.text}"`;
    case 'duration':
      return `${activityTitle}: duration ${field.text}`;
    case 'person':
      return `${activityTitle}: ${field.label.toLowerCase()} (${field.text || 'none'})`;
    default:
      return `${activityTitle}: ${field.label.toLowerCase()}`;
  }
}

/**
 * The changes worth offering to copy: the net recent change per activity field, in the order they were first made. A
 * field edited several times counts once, from its first recent "before" to its value now. A change
 * that was reverted, an activity that is gone and a field that is not an editable plan field (such
 * as restricted preacher notes) are left out.
 */
export function buildCopyCandidates(plan: ServicePlan, entries: readonly V3ChangeLogEntry[]): CopyCandidate[] {
  const ordered = [...entries].sort((a, b) => a.revision - b.revision || a.entryIndex - b.entryIndex);
  const firstBefore = new Map<string, string>();
  for (const entry of ordered) {
    if (entry.itemId === null) continue;
    const key = canonicalFieldKey(entry.fieldKey);
    const id = `${entry.itemId}:${key}`;
    if (!firstBefore.has(id)) firstBefore.set(id, entry.beforeValue ?? '');
  }
  // Offered in the order they were first made.
  const madeAt = new Map([...firstBefore.keys()].map((id, index) => [id, index]));

  const out: CopyCandidate[] = [];
  const seenTitles = new Map<string, number>();
  for (const activity of plan.activities) {
    const fields = planFieldValues(plan, activity);
    // Other services still have the title this activity had before a rename, so that is what it is
    // matched by, for the rename and for every other field edited on it.
    const titleId = `${activity.id}:${TITLE_FIELD_KEY}`;
    const titleField = fields.find((f) => f.key === TITLE_FIELD_KEY)!;
    const renamedFrom = firstBefore.has(titleId) && !sameValue(titleField, firstBefore.get(titleId)!) ? plainText(firstBefore.get(titleId)!).toLowerCase() : null;
    const titleKey = renamedFrom ?? matchTitle(activity);
    const occurrenceNow = seenTitles.get(titleKey) ?? 0;
    seenTitles.set(titleKey, occurrenceNow + 1);
    for (const field of fields) {
      const id = `${activity.id}:${field.key}`;
      if (!firstBefore.has(id)) continue;
      if (!resolveFieldKind(field.key, plan.columns)) continue;
      const before = firstBefore.get(id)!;
      if (sameValue(field, before)) continue;
      const beforeTitle = field.key === TITLE_FIELD_KEY ? plainText(before) : '';
      out.push({
        id,
        itemId: activity.id,
        matchTitle: titleKey,
        occurrence: occurrenceNow,
        fieldKey: field.key,
        fieldKind: field.kind,
        fieldLabel: field.label,
        before,
        after: field.raw,
        summary: summarize(activity.titleText || 'Untitled activity', field, beforeTitle),
        defaultSelected: field.kind !== 'person',
      });
    }
  }
  return out.sort((a, b) => madeAt.get(a.id)! - madeAt.get(b.id)!);
}

export type CopySkipReason = 'no-activity' | 'no-field' | 'already';

export interface CopyWrite {
  candidate: CopyCandidate;
  targetItemId: number;
  /** What the target holds now: the concurrency base for saveField. */
  baseValue: string;
  /** True when the target's value is neither the old nor the new one: the target has its own version. */
  replacesOwn: boolean;
}

export interface TargetCopyPlan {
  writes: CopyWrite[];
  skipped: Array<{ candidate: CopyCandidate; reason: CopySkipReason }>;
}

/** Works out, for one target plan, which candidates apply, which are already there and which have no match. */
export function planCopyToTarget(candidates: readonly CopyCandidate[], target: ServicePlan): TargetCopyPlan {
  const byTitle = new Map<string, ServicePlan['activities']>();
  for (const activity of target.activities) {
    const key = matchTitle(activity);
    byTitle.set(key, [...(byTitle.get(key) ?? []), activity]);
  }
  const result: TargetCopyPlan = { writes: [], skipped: [] };
  for (const candidate of candidates) {
    const activity = byTitle.get(candidate.matchTitle)?.[candidate.occurrence];
    if (!activity) {
      result.skipped.push({ candidate, reason: 'no-activity' });
      continue;
    }
    const field = planFieldValues(target, activity).find((f) => f.key === candidate.fieldKey);
    if (!field || field.kind !== candidate.fieldKind) {
      result.skipped.push({ candidate, reason: 'no-field' });
      continue;
    }
    if (sameValue(field, candidate.after)) {
      result.skipped.push({ candidate, reason: 'already' });
      continue;
    }
    result.writes.push({ candidate, targetItemId: activity.id, baseValue: field.raw, replacesOwn: !sameValue(field, candidate.before) });
  }
  return result;
}

export interface CopyOutcome {
  target: ServiceOption;
  copied: number;
  alreadyThere: number;
  /** Not copied because the service has no matching activity or field. */
  skipped: string[];
  /** Saved over this service's own, different value: the person should know. */
  replaced: string[];
  /** Tried and not saved, with the reason. */
  failed: Array<{ summary: string; error: string }>;
  /** The service could not be read, so nothing was tried. */
  error?: string;
}

type CopyApi = Pick<ServiceActionsApi, 'loadPlan' | 'saveField'>;

/**
 * Copies the chosen changes into each target: reads the target, finds the matching activities and
 * writes each field with saveField, whose concurrency check uses the value just read, so a change
 * made in the meantime is reported and never overwritten silently. Each save is recorded in the
 * target's version history by saveField itself. Targets and writes run one at a time: Rock throttles bursts.
 */
export async function copyChanges(
  api: CopyApi,
  input: { candidates: readonly CopyCandidate[]; targets: readonly ServiceOption[]; prepare?: typeof prepareSaveFieldInput },
): Promise<CopyOutcome[]> {
  const prepare = input.prepare ?? prepareSaveFieldInput;
  const outcomes: CopyOutcome[] = [];
  for (const target of input.targets) {
    const outcome: CopyOutcome = { target, copied: 0, alreadyThere: 0, skipped: [], replaced: [], failed: [] };
    outcomes.push(outcome);
    let plan: ServicePlan;
    try {
      const loaded = await api.loadPlan(target.channelId);
      if (!loaded.success) {
        outcome.error = loaded.error;
        continue;
      }
      plan = loaded.plan;
    } catch {
      outcome.error = 'Could not read this service.';
      continue;
    }
    if (!plan.canEdit) {
      outcome.error = 'You cannot edit this service.';
      continue;
    }

    const work = planCopyToTarget(input.candidates, plan);
    for (const { candidate, reason } of work.skipped) {
      if (reason === 'already') outcome.alreadyThere += 1;
      else outcome.skipped.push(candidate.summary);
    }
    for (const [index, write] of work.writes.entries()) {
      const summary = write.candidate.summary;
      try {
        const payload: SaveFieldInput = prepare(plan, {
          channelId: target.channelId,
          itemId: write.targetItemId,
          field: write.candidate.fieldKey,
          baseValue: write.baseValue,
          value: write.candidate.after,
        });
        const result = await api.saveField(payload);
        if (result.status === 'saved') {
          outcome.copied += 1;
          if (write.replacesOwn) outcome.replaced.push(summary);
        } else if (result.status === 'conflict') outcome.failed.push({ summary, error: 'Someone changed it while you were copying. Nothing was overwritten.' });
        else {
          outcome.failed.push({ summary, error: result.error });
          if (result.reason === 'unauthorized') {
            // Edit access is gone for the whole service: say so for what was never tried.
            for (const rest of work.writes.slice(index + 1)) outcome.failed.push({ summary: rest.candidate.summary, error: 'Not attempted.' });
            break;
          }
        }
      } catch {
        outcome.failed.push({ summary, error: 'It could not be saved.' });
      }
    }
  }
  return outcomes;
}

/** "2 changes copied to 2 services." for the toast when everything went through. */
export function copySummary(outcomes: readonly CopyOutcome[]): string {
  const copied = outcomes.reduce((sum, o) => sum + o.copied, 0);
  const services = outcomes.filter((o) => o.copied > 0).length;
  return `${copied} ${copied === 1 ? 'change' : 'changes'} copied to ${services} ${services === 1 ? 'service' : 'services'}.`;
}

export function copyHadProblems(outcomes: readonly CopyOutcome[]): boolean {
  return outcomes.some((o) => o.error || o.failed.length > 0 || o.skipped.length > 0 || o.replaced.length > 0);
}
