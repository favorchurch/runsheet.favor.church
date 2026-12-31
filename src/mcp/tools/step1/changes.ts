import 'server-only';

import { z } from 'zod';
import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRunsheetTimeZone } from '@/lib/runsheetLiveProgress';
import { isRestrictedChangeFieldKey, sanitizeChangeEntry } from '@/lib/v3/store/redaction';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { v3GetChannelAwareness } from '@/server-actions/v3/store/awareness';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { isApplyRecord, newestFirst } from '@/v3/awareness/model';
import { formatVersionTime, groupVersions } from '@/v3/history/model';
import { PAGE_DEFAULT, type McpTool } from '../../kernel/app-mcp';
import { readPlan } from '../plan';
import { id, oneLine, parsed, written } from '../words';

const input = z.object({ serviceId: id }).strict();
type Input = z.infer<typeof input>;

const READ_AT_ONCE = 300;

/** The entries of whole versions. The last one read may go on beyond what was read, so it waits for the next page. */
function wholeVersions(entries: V3ChangeLogEntry[]): V3ChangeLogEntry[] {
  if (entries.length < READ_AT_ONCE) return entries;
  const last = entries[entries.length - 1].revision;
  const whole = entries.filter(({ revision }) => revision !== last);
  return whole.length ? whole : entries;
}

/** The store cuts restricted notes out as it writes. Cut again here, so that this answer does not rest on every row being so. */
const unrestricted = (entry: V3ChangeLogEntry): V3ChangeLogEntry =>
  isRestrictedChangeFieldKey(entry.fieldKey) ? { ...entry, ...sanitizeChangeEntry(entry) } : entry;

export const changes: McpTool<CallerSession, Input> = {
  name: 'runsheet_changes',
  title: 'Changes to a service',
  description:
    'Tells who changed what in one service and when, newest first, whether anything changed since this person last looked, and who has it open now. Use it for "what changed" or "who edited this". It does not mark anything as seen and cannot bring an older version back: that is on the page.',
  step: 1,
  class: 'read',
  paged: true,
  inputSchema: {
    type: 'object',
    properties: { serviceId: { type: 'integer', minimum: 1, description: 'From runsheet_services.' } },
    required: ['serviceId'],
    additionalProperties: false,
  },
  visibleTo: () => true,
  parse: (raw) => parsed(input, raw),
  run: async ({ serviceId }, { session, page }) => {
    // The plan names the fields and activities, and its read is what lets this person in.
    const { plan } = await readPlan(serviceId, session);
    const cursor = page?.after?.split(':').map(Number);
    const [log, awareness] = await Promise.all([
      v3GetChangeLog(serviceId, { limit: READ_AT_ONCE, ...(cursor ? { before: { revision: cursor[0], entryIndex: cursor[1] } } : {}) }),
      cursor ? null : v3GetChannelAwareness(serviceId),
    ]);
    if (!log.success) throw new Error('The changes could not be read');

    const now = new Date();
    const timeZone = getRunsheetTimeZone(plan.name);
    const read = (log.entries ?? []).map(unrestricted).sort(newestFirst);
    const entries = wholeVersions(read);
    const all = groupVersions(entries.filter((entry) => !isApplyRecord(entry)), plan);
    const limit = page?.limit ?? PAGE_DEFAULT;
    const versions = all.slice(0, limit).map(({ revision, at, by, summary }) => ({
      version: revision,
      at,
      when: formatVersionTime(at, now, timeZone),
      by: oneLine(by),
      what: oneLine(summary, 600),
    }));
    // The next page starts right after the last entry that this one has told.
    const following = all[limit];
    const told = following ? entries.filter(({ revision }) => revision > following.revision) : entries;
    const more = Boolean(following) || entries.length < read.length || read.length === READ_AT_ONCE;
    const last = told[told.length - 1];

    const seen = awareness?.success && awareness.available ? awareness.awareness : undefined;
    const open = seen?.activeUsers.map(({ displayName, mode }) => ({ name: oneLine(displayName), doing: mode }));
    const kept = log.available;
    return {
      text: [
        ...(!kept ? ['This Runsheet does not keep a history.'] : []),
        ...(seen ? [seen.hasUnseenChanges ? 'It changed since you last looked at it.' : 'Nothing changed since you last looked at it.'] : []),
        ...(awareness && kept && !seen ? ['Who has it open could not be read just now.'] : []),
        ...written([
          ...(open ? [`Open now: ${open.map(({ name, doing }) => `${name} (${doing})`).join(', ') || 'nobody'}.`] : []),
          ...versions.map(({ version, when, by, what }) => `- ${when}, ${by}: ${what} [version ${version}]`),
        ]),
        ...(kept && !versions.length ? ['No changes are recorded.'] : []),
        `Times are in ${timeZone}.`,
        ...(more ? ['Older changes are on the next page.'] : []),
      ].join('\n'),
      data: {
        serviceId,
        historyKept: kept,
        // Null: not asked for on this page, or it could not be read.
        changedSinceYouLooked: seen?.hasUnseenChanges ?? null,
        openNow: open ?? null,
        changes: versions,
        timeZone,
      },
      screen: {
        title: 'Changes',
        groups: [{ rows: versions.map(({ version, when, by, what }) => ({ id: String(version), title: what, meta: `${when}, ${by}` })) }],
        empty: 'No changes are recorded.',
      },
      ...(more && last ? { next: `${last.revision}:${last.entryIndex}` } : {}),
    };
  },
};
