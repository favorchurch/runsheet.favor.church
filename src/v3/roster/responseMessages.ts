import type { ResponseUi } from './model';

export function responseFailureMessage(ui: Extract<ResponseUi, { phase: 'failed' }>): string {
  if (ui.failureKind === 'refused') return 'Your response was not saved. Trying again will not help. Message your team leader.';
  if (ui.failureKind === 'other' && ui.error) return ui.error;
  return 'We could not confirm your response was saved. Try again, and message your team leader if it keeps failing.';
}
