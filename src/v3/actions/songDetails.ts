'use client';

import { createContext, useContext } from 'react';
import type { SongRef } from './ServiceActions';

/** Opens a song's details (SongSheet) over the runsheet. Null where no service actions are around the screen. */
export const SongDetailsContext = createContext<((song: SongRef) => void) | null>(null);

/** What a song's name on the runsheet calls when it is pressed, or null: the name is then plain text. */
export const useSongDetails = () => useContext(SongDetailsContext);

/** The name a song's button has for a screen reader, in Cards and in the Table. */
export const songDetailsName = (title: string) => `Song details ${title}`;
