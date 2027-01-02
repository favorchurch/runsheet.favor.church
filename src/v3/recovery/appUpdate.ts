/**
 * After a deploy, a tab that stayed open still calls the server actions of the build it loaded. The
 * server no longer knows them, so every save and poll from that tab fails until it is reloaded. This
 * remembers that it happened, so the app can say so instead of failing quietly.
 */
let outdated = false;
const listeners = new Set<() => void>();

/** Next's error for a server action this deployment does not have (it sets `name` explicitly, so minifying keeps it). */
export function isOutdatedAppError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'UnrecognizedActionError';
}

/** Records the error when it means this tab is out of date. True when it does: retrying cannot help. */
export function reportActionError(error: unknown): boolean {
  if (!isOutdatedAppError(error)) return false;
  if (!outdated) {
    outdated = true;
    listeners.forEach((listener) => listener());
  }
  return true;
}

/**
 * Why a change was not made in an outdated tab: the server does not know the call, so none of it ran. Never said
 * of a change that got no answer, which may have been made.
 */
export const OUTDATED_CHANGE = 'Nothing was changed. Reload the page first.';

export function isAppOutdated(): boolean {
  return outdated;
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tests only: a reload is the only way out of this state in the app. */
export function resetAppUpdateForTests(): void {
  outdated = false;
}
