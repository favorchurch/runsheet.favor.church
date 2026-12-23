/**
 * The people of the photo renders (issue 453): made-up names with a drawn face, no photo, or a
 * photo that fails to load. The last two must read as initials.
 */
import type { TeamGrid, PickerResult } from '@/lib/v3/roster/leader/leaderTypes';
import { initialsFromName } from '@/lib/v3/roster/viewer/viewerRules';
import type { LeaderEditServices } from '@/v3/roster/leader/edit/editTypes';
import { personIdOf, PEOPLE } from '@/v3/roster/leader/fixtureData';
import { drawnFace } from '@/v3/roster/viewer/fixtureData';

/** A picture that cannot load, as when Rock refuses it. */
export const BROKEN_FACE = 'data:image/png;base64,AAAA';

/** By name: a drawn face, or 'broken'. Anyone else has no photo. */
const PHOTOS: Record<string, number | 'broken'> = {
  'Bea Villanueva': 3,
  'Jun Dela Cruz': 1,
  'Tess Navarro-Villaseñor': 5,
  'Paolo Reyes': 'broken',
  'Migs Fernandez': 6,
  'Liza Ramos': 2,
  'Carlo Mendoza': 4,
  'Mara Santos': 7,
};

export const hasPhoto = (name: string) => name in PHOTOS;

export function faceOf(name: string): string {
  const face = PHOTOS[name];
  return typeof face === 'number' ? drawnFace(face) : BROKEN_FACE;
}

const faceById = (_groupId: number, personId: number) => faceOf(PEOPLE[personId - personIdOf(0)] ?? '');

/** The leader screens' photo addresses, by fixture person id. */
export const fixtureTeamPhotos = { grid: faceById, picker: faceById };

/** What a read says about one sample person's picture. */
export const photoFlags = (name: string) => ({ initials: initialsFromName(name), hasPhoto: hasPhoto(name) });

export function withGridPhotos(grid: TeamGrid): TeamGrid {
  return {
    ...grid,
    occurrences: grid.occurrences.map((o) => ({
      ...o,
      cells: o.cells.map((c) => ({ ...c, occupants: c.occupants.map((p) => ({ ...p, ...photoFlags(p.name) })) })),
    })),
  };
}

/** As the server marks them: a guest found by search has no photo. */
export function withPickerPhotos(result: PickerResult): PickerResult {
  return {
    ...result,
    candidates: result.candidates.map((c) => ({ ...c, ...photoFlags(c.name), hasPhoto: c.source === 'team-member' && hasPhoto(c.name) })),
  };
}

/** A fixture Rock's reads with initials and photo flags. */
export function withPhotoReads(services: LeaderEditServices): LeaderEditServices {
  return {
    ...services,
    grid: async (input) => {
      const read = await services.grid(input);
      return read.ok ? { ...read, data: withGridPhotos(read.data) } : read;
    },
    people: async (input) => {
      const read = await services.people(input);
      return read.ok ? { ...read, data: withPickerPhotos(read.data) } : read;
    },
  };
}
