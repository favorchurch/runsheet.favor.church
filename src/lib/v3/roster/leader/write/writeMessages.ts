/** The sentences the leader mutations return. The server writes them; the UI shows them. */

export const WRITE_INVALID = 'That request could not be read.';
export const WRITE_REQUEST_ID_REUSED = 'That request id was already used for a different change.';
export const WRITE_NOT_FOUND = 'That team was not found.';
export const WRITE_READ_FAILED = 'Could not read from Rock, so nothing was changed. Try again.';
export const WRITE_PERSON_NOT_FOUND = 'That person was not found.';
export const WRITE_PAST = 'That service has already happened, so its roster can no longer change.';
export const WRITE_NOT_RUNNING = 'That service is not running on that date, so its roster cannot change.';
export const WRITE_CROSS_DAY = 'An assignment can only move within its own day.';
export const WRITE_SAME_CELL = 'The person is already in that position at that service.';
export const WRITE_DUPLICATE = 'That person is already in that position at this service.';
export const WRITE_BLACKOUT = (reason: string) => `That person is unavailable: ${reason}.`;
export const WRITE_CONFLICT = 'That person is already scheduled at the same time. Confirm to assign anyway.';
export const WRITE_STALE_REMOVED = 'That assignment was already removed. Refresh to see where it stands.';
export const WRITE_STALE_STATE = 'That assignment has already changed. Refresh to see where it stands.';
export const WRITE_FAILED = 'Rock did not accept the change. Nothing changed.';
export const WRITE_UNCONFIRMED = 'Could not confirm the change with Rock. Refresh to see where it stands.';
export const CONFIRMATION_NOT_SENT_SAVED = 'The assignment was saved, but Rock did not confirm it sent the confirmation request. Use Resend to ask them again.';
export const CONFIRMATION_NOT_SENT = 'Rock did not confirm it sent the confirmation request. Try again.';
export const CONFIRMATION_REFUSED = (call: string) => `Rock refused ${call}, so the confirmation request was not sent. Message the app's admin.`;
export const MOVE_NOT_ADDED = 'Rock did not add the new assignment, so the original was kept.';
export const MOVE_ADD_UNCONFIRMED = 'Could not confirm the new assignment with Rock, so the original was kept. Refresh to see where it stands.';
export const MOVE_PARTIAL = 'The new assignment was added but the original was not removed. Remove the original to finish the move.';
export const MOVE_PARTIAL_UNKNOWN = 'The new assignment was added, but Rock could not confirm whether the original was removed. Refresh to see where it stands.';
