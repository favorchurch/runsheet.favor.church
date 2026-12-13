import type { WorkspaceSong } from '@/v3/workspace/types';

export interface PersonOption {
  id: number | string;
  name: string;
}

/**
 * Lookups the editor needs from Rock. The real route binds the existing editor-only server actions
 * (people search, song search); fixtures pass in-memory stand-ins. Both need a connection.
 */
export interface EditorServices {
  searchPeople?: (query: string) => Promise<PersonOption[]>;
  searchSongs?: (query: string) => Promise<WorkspaceSong[]>;
}
