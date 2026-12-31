import { useEffect, useRef, useState } from 'react';
import type { PlanFieldValue } from './fieldModel';
import type { ServiceActionsApi } from './types';

/** A song id stored in a field, or null: none, or the "0" of a music row with no song picked. */
export const songId = (raw: string): number | null => (Number(raw) > 0 ? Number(raw) : null);

/** The titles of the songs named, read one by one. A song whose title cannot be read keeps its number. */
export function useSongTitles(api: Pick<ServiceActionsApi, 'loadSong'>, ids: readonly (number | null)[]): (id: number) => string {
  const [titles, setTitles] = useState<Record<number, string>>({});
  const asked = useRef(new Set<number>());
  const wanted = ids.filter((id): id is number => id !== null).join(',');
  useEffect(() => {
    for (const id of wanted.split(',').filter(Boolean).map(Number)) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void api
        .loadSong({ songId: id, title: '' })
        .then((result) => {
          const title = result.success ? (result.song?.cleanTitle || result.song?.title) : undefined;
          if (title) setTitles((was) => ({ ...was, [id]: title }));
        })
        .catch(() => undefined);
    }
  }, [api, wanted]);
  return (id) => titles[id] ?? `Song #${id}`;
}

/** The song ids among a preview's values, for useSongTitles. */
export const fieldSongs = (fields: readonly PlanFieldValue[]) => fields.map((field) => (field.kind === 'song' ? songId(field.raw) : null));

/** A preview's value as text, a song by its title. */
export function fieldWords(field: PlanFieldValue, song: (id: number) => string): string {
  const id = field.kind === 'song' ? songId(field.raw) : null;
  return id === null ? field.text : song(id);
}
