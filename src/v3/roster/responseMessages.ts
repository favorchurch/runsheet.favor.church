import type { ResponseUi } from './model';

type FailedUi = Extract<ResponseUi, { phase: 'failed' }>;

export const SIGNED_OUT = 'Sign in to see your roster.';
export const NO_PERSON = 'Your sign-in is not linked to a Rock profile, so there is no roster to show.';
export const READ_FAILED = 'Could not read your roster from Rock. Try again.';
export const NOT_FOUND = 'This assignment was not found.';
export const INVALID_RESPONSE = 'That response could not be read.';
export const REASON_ONLY_DECLINE = 'A reason is only sent with a decline.';
export const REASON_REQUIRED = 'Choose a reason to decline.';
export const REASON_REQUIRED_MESSAGE = 'This team asks for a reason when you decline. Choose one.';
export const REASON_INVALID = 'Choose one of the listed reasons.';
export const WRITE_FAILED_READ_FAILED = 'Rock did not accept your response. Refresh to see where it stands.';
export const READ_BACK_FAILED = 'Could not confirm your response with Rock. Refresh to see where it stands.';
export const WRITE_FAILED = 'Rock did not accept your response. Nothing changed.';
export const WRITE_UNCONFIRMED = 'Rock did not record your response. Try again.';
export const NOT_SENT = 'Rock did not confirm your response.';
export const REFUSED_TAG = 'Response not saved';
export const UNCONFIRMED_TAG = 'Response unconfirmed';

/** The server's sentences for a past service and a changed assignment. rosterActions sends them; fixtures reuse them. */
export const PAST_SERVICE_MESSAGE = 'This service has already happened, so the response can no longer change.';
export const CHANGED_MESSAGE = 'This assignment has already changed. Refresh to see where it stands.';

/** The server's own message for a past service, a changed assignment or a missing one. */
function serverMessage(ui: FailedUi): string | null {
  return ui.failureKind === 'other' && ui.error ? ui.error : null;
}

export function responseFailureMessage(ui: FailedUi): string {
  if (ui.failureKind === 'refused') return 'Your response was not saved. Trying again will not help. Message your team leader.';
  return serverMessage(ui) ?? 'We could not confirm your response was saved. Try again, and message your team leader if it keeps failing.';
}

/** Retry helps only when no refusal or server message says the response cannot go through. */
export function canRetry(ui: FailedUi): boolean {
  return ui.failureKind !== 'refused' && serverMessage(ui) === null;
}
