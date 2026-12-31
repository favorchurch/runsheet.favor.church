/** Set on this device when the welcome closes, however it closes (issue 521). */
export const WELCOME_KEY = 'runsheet.welcome.v1';
/** Written and removed at once, to learn whether storage takes a write. */
const PROBE_KEY = 'runsheet.welcome.probe';

/** True when this device has not closed the welcome and can record that it did. Never throws, keeps nothing. */
export function welcomeDue(): boolean {
  try {
    const store = window.localStorage;
    if (store.getItem(WELCOME_KEY) !== null) return false;
    store.setItem(PROBE_KEY, '1');
    store.removeItem(PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function markWelcomeSeen(): void {
  try {
    window.localStorage.setItem(WELCOME_KEY, '1');
  } catch {
    // Storage blocked since it opened: there is nowhere to keep it.
  }
}
