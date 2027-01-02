export interface SheetMusicLink {
  label: string;
  url: string;
}

export interface SongSection {
  title: string;
  content: string;
  isChorus?: boolean;
  youtubeVideoId?: string;
  youtubeUrl?: string;
}

export interface SongDetails {
  id: number;
  title: string;
  cleanTitle: string;
  /** The songwriters. */
  artist?: string;
  /** The band or performer, "Artist" on screen. */
  performer?: string;
  /** The "Version" or "Arrangement" fact. */
  version?: string;
  /** A line in brackets under a fact, e.g. "(based on the recording by Harbor Street)". The first section's text holds it too. */
  versionNote?: string;
  key?: string;
  bpm?: string;
  timeSignature?: string;
  ccli?: string;
  themes?: string;
  rockUrl: string;
  sheetMusicLinks: SheetMusicLink[];
  sections: SongSection[];
  youtubeVideoId?: string;
  youtubeUrl?: string;
  rawContent?: string;
}
