/**
 * Notices, in a tab left open, that the device copy has changed hands (issue 647). A sign-out, and a claim by
 * another person, write a new random value in localStorage; a page remembers the value its own person was let in
 * under. localStorage is read at once, and the browser tells the other tabs of a change. The value names nobody: it is
 * the time it was written and a random part. Once a document has ended it stays ended: only a full load goes on.
 */
export const DEVICE_TURN_KEY = 'runsheet-v3-device-turn';
/** In sessionStorage: the last turn this tab loaded the app again for. It is a value of DEVICE_TURN_KEY. */
export const LOADED_FOR_KEY = 'runsheet-v3-loaded-for';

/** How long a pressed Sign out may take to leave the page, which clears the device itself. */
const LEAVE_MS = 10_000;
/** A window that signs out leaves 1.5 s after it started the turn at the latest. A load waits this long after it. */
export const SIGN_OUT_LEFT_MS = 2_500;

/** The turn this page's person was let in under. Null until somebody was. */
let mine: string | null = null;
/** This document is done: nothing in it counts or is kept any more. */
let over = false;
let quietUntil = 0;
/** Where a pressed Sign out goes. Null once the browser has brought this document back. */
let leavingTo: string | null = null;

/** The device's turn, or `otherwise` when the browser refuses storage. */
function read(otherwise: string | null): string | null {
  try {
    return globalThis.localStorage.getItem(DEVICE_TURN_KEY);
  } catch {
    return otherwise;
  }
}

function startTurn(time: number): string | null {
  const random = Array.from(globalThis.crypto.getRandomValues(new Uint32Array(2)), (part) => part.toString(36)).join('');
  const turn = `${time.toString(36)}-${random}`;
  try {
    globalThis.localStorage.setItem(DEVICE_TURN_KEY, turn);
    return turn;
  } catch {
    return null;
  }
}

/** Starts a new turn: whoever was here before no longer is. */
export function passDevice(): void {
  startTurn(Date.now());
}

/** This page's person takes the device over from another person. */
export function takeDevice(): void {
  mine = startTurn(Date.now()) ?? mine;
}

/** When a turn started, on this device's clock: the first part of its value. */
const startOf = (turn: string) => parseInt(turn, 36);

/** Remembers that this tab loads the app again for this turn. False when the browser refuses storage. */
export function noteLoad(turn: string | null): boolean {
  try {
    globalThis.sessionStorage.setItem(LOADED_FOR_KEY, turn ?? '');
    return true;
  } catch {
    return false;
  }
}

function loadedFor(turn: string): boolean {
  try {
    return globalThis.sessionStorage.getItem(LOADED_FOR_KEY) === turn;
  } catch {
    return false;
  }
}

/**
 * This page's person was let in. False when the device has changed hands since the server was asked: for the load
 * itself, when the turn started after the load did. That is said once for one turn in a tab, so that a wrong device
 * clock cannot make the app load again and again: the next load takes the turn as its own, and so does a load that
 * cannot remember it. `answered` is false for the offline page's kept HTML, which is no answer of the server.
 */
export function holdDevice(answered = true): boolean {
  if (over) return false;
  if (mine !== null) return !deviceMoved();
  const turn = read(null);
  if (answered && turn !== null && startOf(turn) > performance.timeOrigin && !loadedFor(turn) && noteLoad(turn)) return false;
  // The first turn of a device replaces nobody's, so it is given no time.
  mine = turn ?? startTurn(0);
  return true;
}

/** Ends this document, for good. */
export function endDocument(): void {
  over = true;
}

/** Whether this page may claim the device, and read and keep copies on it. Also false while a pressed Sign out leaves. */
export function mayUseDevice(): boolean {
  return !over && (mine === null || read(mine) === mine);
}

/** Whether the device has changed hands since this page's person was let in. */
export function deviceMoved(): boolean {
  return mine !== null && Date.now() >= quietUntil && read(mine) !== mine;
}

/**
 * Sends a change of this page's person. Once the device has changed hands it is not sent, as the server would save it
 * under the next person's name. It is then never answered either: this page names nobody and loads again.
 */
export function sendAsMine<T>(send: () => Promise<T>): Promise<T> {
  return deviceMoved() ? new Promise<T>(() => undefined) : send();
}

/** Sign out was pressed here: the page stays as it is until it leaves. */
export function leaveDevice(href: string): void {
  quietUntil = Date.now() + LEAVE_MS;
  leavingTo = href;
}

/** The address of a Sign out pressed here that has not left yet: loading the page again would take its place. */
export function signOutUnderWay(): string | null {
  return leavingTo;
}

/**
 * Calls `done` with the turn there is once a sign-out that started it has had time to leave. A turn that starts
 * meanwhile gets its own time. By a wrong clock the wait is at most that long for each turn. Returns the way to stop.
 */
export function whenTurnSettled(done: (turn: string | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waited: string | null | undefined;
  const step = () => {
    const turn = read(null);
    const left = turn === null ? SIGN_OUT_LEFT_MS : Math.min(startOf(turn) + SIGN_OUT_LEFT_MS - Date.now(), SIGN_OUT_LEFT_MS);
    if (turn === waited || !(left > 0)) return done(turn);
    waited = turn;
    timer = setTimeout(step, left);
  };
  step();
  return () => clearTimeout(timer);
}

/**
 * Calls `moved` when the device has changed hands: at once while this tab is visible beside another window, and
 * when it is looked at again or a history step is taken. Returns the way to stop.
 */
export function watchDevice(moved: () => void): () => void {
  const look = () => {
    if (deviceMoved()) moved();
  };
  const back = (event: PageTransitionEvent) => {
    // Kept whole by the browser after a sign-out here, and brought back.
    const left = event.persisted && quietUntil > 0;
    if (event.persisted) {
      quietUntil = 0;
      leavingTo = null;
    }
    if (left) moved();
    else look();
  };
  window.addEventListener('storage', look);
  window.addEventListener('focus', look);
  window.addEventListener('popstate', look);
  window.addEventListener('pageshow', back);
  document.addEventListener('visibilitychange', look);
  return () => {
    window.removeEventListener('storage', look);
    window.removeEventListener('focus', look);
    window.removeEventListener('popstate', look);
    window.removeEventListener('pageshow', back);
    document.removeEventListener('visibilitychange', look);
  };
}

/** As a new load. What is in the browser's storage stays. */
export function newDocumentForTests(): void {
  mine = null;
  over = false;
  quietUntil = 0;
  leavingTo = null;
}

/** As a new load on a device nobody has used. */
export function resetDeviceTurnForTests(): void {
  globalThis.localStorage?.removeItem(DEVICE_TURN_KEY);
  globalThis.sessionStorage?.removeItem(LOADED_FOR_KEY);
  newDocumentForTests();
}
