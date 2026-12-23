import 'server-only';

/** How long one place check answers for the pictures of one screen. */
export const PHOTO_PLACE_TTL_MS = 60_000;

/** A place as checked: the photo id of each person in it who has one. Held in memory only, never sent. */
export interface CheckedPlace {
  photos: ReadonlyMap<number, number>;
}

interface Entry {
  until: number;
  value: Promise<CheckedPlace | null>;
}

const kept = new Map<string, Entry>();

export function clearPhotoPlaces(): void {
  kept.clear();
}

function live(key: string): Entry | undefined {
  const entry = kept.get(key);
  return entry && entry.until > Date.now() ? entry : undefined;
}

/** Starts a check and lets every ask share it. A refusal (null) or a failure is dropped, never kept. */
function start(key: string, check: () => Promise<CheckedPlace | null>): Entry {
  const now = Date.now();
  for (const [other, entry] of kept) if (entry.until <= now) kept.delete(other);
  const entry: Entry = { until: now + PHOTO_PLACE_TTL_MS, value: check() };
  kept.set(key, entry);
  const drop = () => {
    if (kept.get(key) === entry) kept.delete(key);
  };
  entry.value.then((place) => place ?? drop(), drop);
  return entry;
}

/**
 * The pictured person's photo id, when the signed-in person may see them in this place. The check is
 * shared per signed-in person and place for at most PHOTO_PLACE_TTL_MS, never across people.
 *
 * Someone missing from a check made earlier may have joined the place since, so the answer is never
 * a kept refusal: `miss` asks about that one person, or else the place is checked once more.
 */
export async function photoIdAtPlace<P extends CheckedPlace>(
  viewerPersonId: number,
  place: string,
  personId: number,
  check: () => Promise<P | null>,
  miss?: (held: P) => Promise<number | null>,
): Promise<number | null> {
  const key = `${viewerPersonId}|${place}`;
  const earlier = live(key);
  const entry = earlier ?? start(key, check);
  const held = (await entry.value) as P | null;
  if (!held) return null;
  const photoId = held.photos.get(personId);
  if (photoId) return photoId;
  if (miss) return miss(held);
  if (!earlier) return null;
  if (kept.get(key) === entry) kept.delete(key);
  const again = await (live(key) ?? start(key, check)).value;
  return again?.photos.get(personId) ?? null;
}
