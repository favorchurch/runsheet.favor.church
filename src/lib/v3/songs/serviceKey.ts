/**
 * The key a song is played in for one service (runsheet 251): stored per activity in the Rock item
 * attribute SONGKEYS. The library song's own key is never written. Relative imports only (ts-node).
 */

export const SONG_KEYS_FIELD_KEY = 'SONGKEYS';

/** The 28 keys a service can play in: 14 major, then 14 minor. */
export const MAJOR_KEYS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
export const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm', 'Am', 'Bbm', 'Bm'] as const;

const KEYS: ReadonlySet<string> = new Set<string>([...MAJOR_KEYS, ...MINOR_KEYS]);

/** Empty (not set), or keys of the list in the order played, joined by a plain hyphen: "Bb-B-C". */
export function isStoredSongKeys(value: string): boolean {
  return value === '' || value.split('-').every((key) => KEYS.has(key));
}
