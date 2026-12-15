/** What is still on its way to Rock when editing is turned off. */
export type PendingWork =
  | { kind: 'saved' }
  | { kind: 'saving' | 'offline' | 'conflict' | 'failed'; count: number };

function changes(count: number): string {
  return count === 1 ? '1 change is' : `${count} changes are`;
}

/**
 * The toast after Finish editing (SPEC 13.4). Nothing is discarded: unsaved work keeps saving, stays
 * on this device or waits for a decision, and the toast says which.
 */
export function finishEditingMessage(pending: PendingWork | undefined): string {
  if (!pending || pending.kind === 'saved' || pending.count === 0) return 'Editing is off. Your changes are saved.';
  const lead = `Editing is off. ${changes(pending.count)}`;
  switch (pending.kind) {
    case 'offline':
      return `${lead} saved on this device and will sync when you reconnect.`;
    case 'conflict':
      return `${lead} waiting for your decision.`;
    case 'failed':
      return `${lead} not saved yet. Retry from the save status.`;
    default:
      return `${lead} still saving.`;
  }
}

export const EDITING_ON = 'Editing is on.';
export const EDITING_OFF = 'Editing is off.';
