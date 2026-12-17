import type { ResponseUi } from './model';

type FailedUi = Extract<ResponseUi, { phase: 'failed' }>;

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
