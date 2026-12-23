'use client';

import { createContext, useContext } from 'react';
import { initialsFromName, pickerPhotoPath, viewerPhotoPath } from '@/lib/v3/roster/viewer/viewerRules';
import { PersonFace } from '@/v3/ui';
import type { PhotoHint } from './leaderModel';

/** Where each place's pictures come from. Fixtures give drawn faces. */
export interface TeamPhotos {
  grid: (groupId: number, personId: number) => string;
  picker: (groupId: number, personId: number) => string;
}

export const TeamPhotosContext = createContext<TeamPhotos>({ grid: viewerPhotoPath, picker: pickerPhotoPath });

export function TeamFace({ groupId, person }: { groupId: number; person: PhotoHint & { personId: number | null; name: string } }) {
  const photos = useContext(TeamPhotosContext);
  const { personId, hasPhoto, photoPlace = 'grid' } = person;
  return (
    <PersonFace
      initials={person.initials ?? initialsFromName(person.name)}
      src={hasPhoto && personId !== null ? photos[photoPlace](groupId, personId) : undefined}
    />
  );
}
