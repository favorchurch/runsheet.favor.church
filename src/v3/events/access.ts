import { eventAccessFacts, type EventAccessFacts } from '@/lib/eventPermissions';

/**
 * What the #149 event entries need to know about the signed-in person, read on the server with the
 * same helper the classic RunsheetManager uses. Plain data, so a page can hand it to a client screen.
 * Every server action still checks its own access; this only decides which entries show.
 */
export type EventAccess = EventAccessFacts;

export const eventAccess = eventAccessFacts;
