import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { getOfflineStore, ownedBy, type OfflineStore } from './store';
import type { CachedPlan, ConfirmedPerson, HomeCopy, SavedHome, SavedTabService } from './types';

/**
 * The copies a page may show before fresh data arrives: Home, the service the Runsheet tab opened,
 * and saved runsheets. A load answers only for the person and access the server confirmed, and
 * null otherwise. Nothing here is kept in module memory, and nothing here throws: a device that
 * cannot store, or a copy that cannot be read, is simply no copy.
 *
 * A save is skipped until OfflineSupport has made the device copy this person's. It never claims the
 * device itself, so a tab left open for someone else cannot take it back.
 *
 * Both live in the `plans` store, so every clear (this release's and the last one's) removes them.
 * Their keys start with no person id, so they are never listed as runsheets.
 */
export const HOME_COPY_KEY = 'view|home';
export const TAB_SERVICE_KEY = 'view|tab';

type StoreSource = OfflineStore | Promise<OfflineStore>;

async function onDevice<T>(source: StoreSource | undefined, work: (store: OfflineStore) => Promise<T>): Promise<T | null> {
  try {
    const store = await (source ?? getOfflineStore());
    return store.onDevice ? await work(store) : null;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** Saved for this person with this access. A record without a stamp never matches. */
function isTheirs(record: unknown, person: ConfirmedPerson): record is Record<string, unknown> {
  return isObject(record) && Boolean(person.accessStamp) && record.personId === person.personId && record.stamp === person.accessStamp;
}

function isCard(card: unknown): boolean {
  if (!isObject(card) || !isObject(card.rundown)) return false;
  const { state, cues } = card.rundown;
  return (
    typeof card.id === 'number' &&
    typeof card.heading === 'string' &&
    typeof card.meta === 'string' &&
    // An event with no runsheet yet (issue 625) has nothing to open. Every other card has.
    (state === 'awaiting'
      ? card.href === null
      : typeof card.href === 'string' && (state === 'empty' || state === 'error' || (state === 'ready' && Array.isArray(cues) && cues.every(isObject))))
  );
}

function isHomeDay(day: unknown): boolean {
  if (!isObject(day)) return false;
  if (day.state === 'none') return typeof day.campusName === 'string';
  return (
    day.state === 'ready' &&
    typeof day.date === 'string' &&
    typeof day.heading === 'string' &&
    Array.isArray(day.meta) &&
    Array.isArray(day.cards) &&
    day.cards.every(isCard)
  );
}

function isRunsheet(record: Record<string, unknown>, channelId: number): boolean {
  const { plan } = record;
  return (
    record.channelId === channelId &&
    typeof record.title === 'string' &&
    typeof record.sub === 'string' &&
    isTime(record.confirmedAt) &&
    isObject(record.songs) &&
    isObject(plan) &&
    plan.channelId === channelId &&
    Array.isArray(plan.activities) &&
    Array.isArray(plan.columns) &&
    Array.isArray(plan.keyRoles)
  );
}

/** Keeps what Home shows. A read that failed leaves the last good copy in place. */
export async function saveHome(
  person: ConfirmedPerson,
  home: Omit<HomeCopy, 'day'> & { day: HomeDay },
  store?: StoreSource,
): Promise<void> {
  const { day, campus, readAt } = home;
  if (!person.accessStamp || day.state === 'error') return;
  const record: SavedHome = { personId: person.personId, stamp: person.accessStamp, day, campus, readAt };
  await onDevice(store, (device) =>
    // The copy with the newer time stays.
    device.writeCopy(person.personId, HOME_COPY_KEY, record, (held) => !((asHome(held, person)?.readAt ?? '') > readAt)),
  );
}

function asHome(record: unknown, person: ConfirmedPerson): SavedHome | null {
  return isTheirs(record, person) && isTime(record.readAt) && isHomeDay(record.day) ? (record as unknown as SavedHome) : null;
}

export async function loadHome(person: ConfirmedPerson, store?: StoreSource): Promise<SavedHome | null> {
  return onDevice(store, async (device) => asHome(await device.readAs(person.personId, (area) => area.get('plans', HOME_COPY_KEY)), person));
}

/** Keeps which service the Runsheet tab opened, dated on that runsheet's own campus clock. */
export async function saveTabService(
  person: ConfirmedPerson,
  service: { channelId: number; timeZone: string },
  now: Date = new Date(),
  store?: StoreSource,
): Promise<void> {
  if (!person.accessStamp) return;
  await onDevice(store, (device) => {
    const record: SavedTabService = {
      personId: person.personId,
      stamp: person.accessStamp,
      channelId: service.channelId,
      date: readCampusClock(now, service.timeZone).dateKey,
      timeZone: service.timeZone,
    };
    return device.writeCopy(person.personId, TAB_SERVICE_KEY, record);
  });
}

/** The service the Runsheet tab opened earlier the same campus-local day, or null. */
export async function loadTabService(
  person: ConfirmedPerson,
  now: Date = new Date(),
  store?: StoreSource,
): Promise<SavedTabService | null> {
  return onDevice(store, async (device) => {
    const record = await device.readAs(person.personId, (area) => area.get('plans', TAB_SERVICE_KEY));
    if (!isTheirs(record, person) || typeof record.channelId !== 'number' || typeof record.timeZone !== 'string') return null;
    // A time zone that cannot be read throws, which is no copy.
    return record.date === readCampusClock(now, record.timeZone).dateKey ? (record as unknown as SavedTabService) : null;
  });
}

/** The runsheet the Runsheet tab has open, with the campus it is kept under. */
export type TabRunsheet = Pick<CachedPlan, 'campus' | 'title' | 'time' | 'sub' | 'songs'> & {
  plan: ServicePlan;
  /** The clock the service runs on. */
  timeZone: string;
};

/**
 * Keeps the Runsheet tab's runsheet and which one it was. A service link's workspace keeps its own
 * copy; the tab has no offline workspace, so it is kept here.
 */
export async function keepTabRunsheet(person: ConfirmedPerson, stamp: string, tab: TabRunsheet, store?: StoreSource): Promise<void> {
  const { campus, plan, title, time, sub, songs, timeZone } = tab;
  await onDevice(store, async (device) => {
    const identity = { personId: person.personId, campus };
    const held = await device.loadPlan(identity, plan.channelId);
    // Back can bring up an older answer of the tab: it must not replace a newer copy read since.
    if (held?.stamp === stamp && held.confirmedAt > plan.loadedAt) return;
    await device.savePlan(identity, { channelId: plan.channelId, plan, title, time, sub, songs, confirmedAt: plan.loadedAt, stamp });
  });
  await saveTabService(person, { channelId: plan.channelId, timeZone }, new Date(), store);
}

/** Deletes the saved copy of a runsheet this person may no longer see, or that is gone. */
export async function deleteSavedPlan(person: ConfirmedPerson, channelId: number, store?: StoreSource): Promise<void> {
  await onDevice(store, (device) => device.deletePlans(person.personId, channelId));
}

/**
 * Deletes the copies saved under other access than this person has now, so that nothing lists them. A copy
 * without a stamp is for offline reading only and stays, as does every draft.
 */
export async function dropOtherAccess(person: ConfirmedPerson, store?: StoreSource): Promise<void> {
  await onDevice(store, (device) =>
    device.deleteCopies(person.personId, ({ stamp }) => typeof stamp === 'string' && stamp !== person.accessStamp),
  );
}

/**
 * The saved copy of one runsheet, to show before the fresh one. A direct link knows only the channel,
 * so it is found under any campus; the newest confirmation wins. Saving is OfflineStore.savePlan
 * with a `stamp`.
 */
export async function loadSavedPlan(person: ConfirmedPerson, channelId: number, store?: StoreSource): Promise<CachedPlan | null> {
  return onDevice(store, async (device) => {
    const records = await device.readAs(person.personId, async (area) => {
      const keys = (await area.keys('plans')).filter((key) => ownedBy(key, person.personId) && key.endsWith(`|${channelId}`));
      return Promise.all(keys.map((key) => area.get('plans', key)));
    });
    const copies = (records ?? []).filter(
      (record) => isTheirs(record, person) && isRunsheet(record, channelId),
    ) as unknown as CachedPlan[];
    return copies.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0] ?? null;
  });
}
