/**
 * The list a dry run saves and --apply takes back. It is sealed with a hash of its content, so a list
 * edited, cut short or made for another Rock is refused. Relative imports only (ts-node).
 */
import { createHash } from 'crypto';
import { z } from 'zod';
import { CliRefusal, type Target } from '../../templates/cli';
import { SONG_KEY, SONG_KEYS_KEY, TITLE_KEY, type ActivityPlan, type FieldChange } from './plan';

export const LIST_KIND = 'song-key-backfill-dry-run';

type ChangePlan = Extract<ActivityPlan, { kind: 'change' }>;
type UnclearPlan = Extract<ActivityPlan, { kind: 'unclear' }>;

export interface RunsheetReport {
  channelId: number;
  name: string;
  activities: number;
  changes: Array<{ itemId: number } & Omit<ChangePlan, 'kind' | 'changes'>>;
  unclear: Array<{ itemId: number } & Omit<UnclearPlan, 'kind'>>;
  /** `fields` for one saveDraft call on this runsheet. */
  fields: FieldChange[];
}

/** Whether the person of the API key may make the changes. */
export interface AccessCheck {
  person: { id: number; name: string } | null;
  /** Why the check could not name a person, or could not be made. */
  problem: string | null;
  refused: Array<{ channelId: number; name: string; error: string }>;
}

export interface BackfillReport {
  kind: typeof LIST_KIND;
  env: string;
  rockHost: string;
  createdAt: string;
  songs: number;
  counts: Record<string, number>;
  /** No date with a year in the name: a person says whether it is still to come. */
  undated: Array<{ channelId: number; name: string }>;
  runsheets: RunsheetReport[];
  access?: AccessCheck;
  fieldProblem?: string | null;
  /** Why --apply would refuse the locks, when it would. */
  lockProblem?: string | null;
  locksReached?: boolean;
  /** Why --apply would refuse the version store, when it would. */
  storeProblem?: string | null;
}

const Id = z.number().int().positive();
const ListSchema = z.object({
  createdAt: z.string(),
  runsheets: z
    .array(
      z.object({
        channelId: Id,
        name: z.string(),
        changes: z.array(z.object({ itemId: Id, before: z.object({ title: z.string(), song: z.string(), keys: z.string() }) })),
        fields: z.array(
          z.object({ itemId: Id, field: z.enum([TITLE_KEY, SONG_KEY, SONG_KEYS_KEY]), baseValue: z.string().nullable(), value: z.string().min(1) }),
        ),
      }),
    )
    .refine((sheets) => new Set(sheets.map((s) => s.channelId)).size === sheets.length, 'a runsheet is listed twice')
    .refine((sheets) => sheets.every((s) => s.fields.every((f) => s.changes.some((c) => c.itemId === f.itemId))), 'a change has no activity'),
});

/** A hash of the JSON form: the list's seal, and what tells one Save of a service from another. */
export const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const sealList = (report: BackfillReport): BackfillReport & { seal: string } => ({ ...report, seal: hashOf(report) });

/** The list as the dry run made it, for this environment and Rock host; anything else is refused. */
export function readList(text: string, target: Pick<Target, 'env' | 'host'>): BackfillReport {
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CliRefusal('The list cannot be read: it is not JSON.');
  }
  if (!raw || typeof raw !== 'object' || raw.kind !== LIST_KIND) throw new CliRefusal('This is not a list the dry run made.');
  const { seal, ...body } = raw;
  if (seal !== hashOf(body)) throw new CliRefusal('The list was changed since the dry run made it. Make a new one.');
  if (body.env !== target.env || body.rockHost !== target.host) {
    throw new CliRefusal(`The list was made for ${String(body.rockHost)} (${String(body.env)}), not ${target.host} (${target.env}).`);
  }
  if (!ListSchema.safeParse(body).success) throw new CliRefusal('The list cannot be read: it is not in the form this script takes.');
  return body as unknown as BackfillReport;
}
