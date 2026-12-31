/**
 * Changes on this device of a person who may no longer edit the runsheet (issue 555). They can be read out or removed,
 * and nothing here sends.
 */
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { sectionWords } from '@/lib/v3/sections/change/words';
import { activityTitle, displayValue, fieldLabel } from '@/v3/offline/draft';
import type { CachedServicePlan, OfflineIdentity } from '@/v3/offline/types';
import { offlineKey } from '@/v3/offline/store';
import type { DraftDevice } from './device/store';
import type { ReadLegacy } from './legacy';
import { createDraft, draftCount, draftPlan, rebaseDraft, UNPICKED_SONG, type RunsheetDraft } from './model';
import type { DraftTabs } from './tabs';

export interface LostChanges {
  draft: RunsheetDraft;
  /** Removes them from this device, for good. False when that did not work. */
  remove(): Promise<boolean>;
}

/** What is kept here for this person and runsheet and is not stored in Rock, or null. */
export async function readLostChanges(plan: CachedServicePlan, identity: OfflineIdentity, device: DraftDevice, legacy?: ReadLegacy, tabs: DraftTabs | null = null): Promise<LostChanges | null> {
  const [record, old] = await Promise.all([device.load(identity, plan.channelId).catch(() => null), legacy ? legacy(identity, plan.channelId).catch(() => null) : null]);
  const kept: RunsheetDraft = record ? { ...record.draft, past: [], future: [], reported: [] } : createDraft(plan);
  const joined = rebaseDraft(plan, kept);
  const draft = old ? old.merge(plan, joined).draft : joined;
  if (draftCount(draft) === 0) return null;
  return {
    draft,
    async remove() {
      const key = offlineKey(identity, plan.channelId);
      const alone = <T>(name: string, work: () => Promise<T>) => (tabs ? tabs.alone(`${name}|${key}`, work) : work());
      const removed = await alone('send', async () => {
        // As Discard does: a tab opened before access was lost may still hold them, and would write them back.
        if (tabs) {
          await alone('write', () => device.take(identity, plan.channelId, tabs.id));
          tabs.post(key, 'taken');
        }
        const result = await alone('write', () => device.remove(identity, plan.channelId, tabs?.id));
        if (result.ok) tabs?.post(key, 'removed');
        return result.ok;
      }).catch(() => false);
      if (!removed) return false;
      return old ? old.clear().then(() => true, () => false) : true;
    },
  };
}

/** The changes as plain text, one line each, for someone who enters them by hand. `songs`: the names of songs by id. */
export function describeLostChanges(plan: CachedServicePlan, draft: RunsheetDraft, serviceTitle: string, songs: ReadonlyMap<number, string>): string {
  const { edits } = draft;
  const rows = draftPlan(plan, draft).activities;
  const titles = new Map<number, string>();
  for (const [id, fields] of Object.entries(draft.seen)) titles.set(Number(id), activityTitle({ titleText: displayValue(TITLE_FIELD_KEY, fields[TITLE_FIELD_KEY] ?? '') }));
  // A stored row by its stored title: that is the one others see.
  for (const row of [...rows, ...plan.activities]) titles.set(row.id, activityTitle(row));
  const name = (id: number) => titles.get(id) ?? 'Untitled activity';
  const value = (field: string, stored: string) => {
    if (field === SECTION_FIELD_KEY) return sectionWords(stored, plan.serviceStartMinutes);
    if (field !== SONG_FIELD_KEY) return displayValue(field, stored);
    if (!stored || stored === UNPICKED_SONG) return 'Empty';
    return songs.get(Number(stored)) ?? 'another song (its name was not kept)';
  };
  const label = (field: string) => (field === SECTION_FIELD_KEY ? 'Section time' : fieldLabel(plan, field));
  const place = (id: number) => {
    const at = rows.findIndex((row) => row.id === id);
    return at > 0 ? `after ${name(rows[at - 1].id)}` : 'first';
  };

  const lines: string[] = [];
  const cell = ({ itemId, field, value: stored }: { itemId: number; field: string; value: string }) => lines.push(`- ${name(itemId)} · ${label(field)}: ${value(field, stored)}`);
  const gone = new Set([...Object.keys(edits.deleted).map(Number), ...edits.groups.flatMap((group) => (group.remove ? [group.remove.itemId] : []))]);
  for (const change of Object.values(edits.cells)) if (!gone.has(change.itemId)) cell(change);
  for (const group of edits.groups) {
    if (group.insert) lines.push(`- New section "${displayValue(TITLE_FIELD_KEY, group.insert.title)}", ${place(group.id)}`);
    group.fields.filter((field) => !gone.has(field.itemId)).forEach(cell);
  }
  for (const [id, values] of Object.entries(edits.added)) {
    lines.push(`- New activity "${name(Number(id))}", ${place(Number(id))}`);
    for (const [field, stored] of Object.entries(values)) {
      if (field === TITLE_FIELD_KEY || field === SIBLINGKEY_ATTRIBUTE_KEY || !stored || stored === UNPICKED_SONG) continue;
      lines.push(`  ${label(field)}: ${value(field, stored)}`);
    }
  }
  for (const { id } of edits.placed) if (id > 0 && !gone.has(id)) lines.push(`- ${name(id)}: moved, now ${place(id)}`);
  for (const id of gone) lines.push(`- ${name(id)}: deleted`);
  return [`Changes to ${serviceTitle} that were not saved:`, ...lines].join('\n');
}
