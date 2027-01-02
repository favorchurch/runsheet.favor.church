import { FALLBACK_RUNSHEET_COLUMNS, isPersonColumn, LEGACY_FIELD_BY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText, isRichTextEmpty } from '@/lib/richText';
import { canonicalFieldKey } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { sectionSummary } from '@/lib/v3/sections/change/words';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { isRestrictedPreacherNoteField, withoutPersonKeys } from '@/lib/v3/store/redaction';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';

/** The store keeps at most this many characters of a value: a value this long may be cut short. */
export const STORED_VALUE_MAX = 10_000;

/** What of a plan names the fields and activities in a line. */
export type PlanLike = Pick<ServicePlan, 'columns' | 'activities'> & Partial<Pick<ServicePlan, 'serviceStartMinutes'>>;

const GENERATED_SUMMARY = /^(Set|Updated|Cleared) /;
/** The generated form for a SECTION entry, which would name the key and quote the stored value. */
const GENERATED_SECTION_SUMMARY = /^(Set|Updated|Cleared) SECTION\b/;
const PREVIEW_LENGTH = 80;
/** A tag or an entity the store cut in the middle, at the end of a text. */
const CUT_MARKUP = /(?:<\/?[a-z][^<>]*|<\/?|&#?[a-z0-9]*)…?$/i;

function plain(html: string | null | undefined): string {
  const value = html ?? '';
  const cut = value.length >= STORED_VALUE_MAX || value.endsWith('…');
  return htmlToPlainText(cut ? value.replace(CUT_MARKUP, '') : value).replace(/\s+/g, ' ').trim();
}

function preview(text: string): string {
  return text.length <= PREVIEW_LENGTH ? text : `${text.slice(0, PREVIEW_LENGTH - 1)}…`;
}

/** The name a standard team column goes by, for a line read without the runsheet's own columns (Home). */
function standardName(key: string): string | undefined {
  const field = LEGACY_FIELD_BY_ATTRIBUTE_KEY[key];
  return field && FALLBACK_RUNSHEET_COLUMNS.find((col) => LEGACY_FIELD_BY_ATTRIBUTE_KEY[col.key] === field)?.name;
}

/**
 * "ACTIVITYTITLE" is the database key; people see "Title". Team columns use their own names. The one person column is
 * "People", as the Table heads it, whatever Rock calls it; where a runsheet has several, each goes by its own name.
 */
export function fieldLabel(fieldKey: string, plan: PlanLike | undefined): string {
  const key = canonicalFieldKey(fieldKey);
  if (key === TITLE_FIELD_KEY) return 'Title';
  if (key === DURATION_FIELD_KEY) return 'Duration';
  if (key === SONG_FIELD_KEY) return 'Song';
  if (key === SONG_KEYS_FIELD_KEY) return 'Song key';
  if (key === SECTION_FIELD_KEY) return 'Section time';
  const column = plan?.columns.find((col) => col.key === key);
  const people = plan?.columns.filter((col) => col.kind === 'person') ?? [];
  if (column ? column.kind === 'person' && people.length === 1 : people.length === 0 && isPersonColumn({ key })) return 'People';
  const name = column?.name || standardName(key);
  if (name) return name;
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Field';
}

/**
 * The line shown for one entry, wherever a change is shown. Entries the app generated ("Updated
 * ACTIVITYTITLE on ...", "Set X to \"<p>...</p>\"") are rebuilt from the entry's own values with the
 * field's display name and plain text; a summary someone wrote is shown as written.
 */
export function readableSummary(entry: V3ChangeLogEntry, plan?: PlanLike): string {
  if (!GENERATED_SUMMARY.test(entry.summary) || !entry.fieldKey || isRestrictedPreacherNoteField(entry.fieldKey)) return entry.summary;
  // The server words a section change itself, and "Set section time on …" is already plain.
  const section = canonicalFieldKey(entry.fieldKey) === SECTION_FIELD_KEY;
  if (section && !GENERATED_SECTION_SUMMARY.test(entry.summary)) return entry.summary;
  const label = fieldLabel(entry.fieldKey, plan);
  const activity = entry.itemId === null ? undefined : plan?.activities.find((a) => a.id === entry.itemId);
  const stored = /\son "(.*?)"(?:\sto\s|$)/.exec(entry.summary)?.[1];
  const title = activity?.titleText || plain(stored);
  // A song's key typed in its title stands beside the name on the card, not in it.
  const itemText = titleKeys(title)?.name || title;
  if (section) return sectionSummary(preview(itemText), entry.beforeValue, entry.afterValue, plan?.serviceStartMinutes);
  const itemSuffix = itemText ? ` on "${preview(itemText)}"` : '';
  // An editor's entry still holds the key Rock stores a person under: no line shows it.
  const before = withoutPersonKeys(plain(entry.beforeValue));
  const after = withoutPersonKeys(plain(entry.afterValue));
  if (canonicalFieldKey(entry.fieldKey) === SONG_KEYS_FIELD_KEY) {
    if (!before && after) return `Set song key${itemSuffix} to ${preview(after)}`;
    if (before && !after) return `Cleared song key${itemSuffix} (was ${preview(before)})`;
    if (before && after) return `Song key${itemSuffix}: ${preview(before)} to ${preview(after)}`;
  }
  if (!before && after) return `Set ${label}${itemSuffix} to "${preview(after)}"`;
  // Markup with no words in it is a cleared field. A value that is only a link is not, and one the entry does not hold is unknown.
  const cleared = entry.afterValue === null ? Boolean(before) || entry.summary.startsWith('Cleared ') : isRichTextEmpty(entry.afterValue);
  return `${cleared && !after ? 'Cleared' : 'Updated'} ${label}${itemSuffix}`;
}
