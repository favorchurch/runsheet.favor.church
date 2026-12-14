/**
 * "Key roles unfilled" for the Services list: a stored `Roster: <role>` row
 * whose person value is empty. These rows mirror the roster card; a runsheet
 * with none says nothing either way.
 */
import { getVitalRoleValue } from '@/lib/eventTeamRoster';
import type { RunsheetDetails } from '@/types/Runsheet';

const ROSTER_PREFIX = 'Roster: ';

/** Text cells hold rich-text HTML, so an emptied cell can still read `<p></p>`. */
const plainText = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();

export function hasUnfilledKeyRoles(details: Pick<RunsheetDetails, 'items' | 'columns'>): boolean {
  return details.items
    .filter((item) => !item.isDeleted && item.title?.startsWith(ROSTER_PREFIX))
    .some((item) => !plainText(getVitalRoleValue(item.title.slice(ROSTER_PREFIX.length), details.items, details.columns)));
}
