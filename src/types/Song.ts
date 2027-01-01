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
  artist?: string;
  /** Which recording or arrangement this is, e.g. "(based on the recording by Harbor Street)". */
  version?: string;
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
