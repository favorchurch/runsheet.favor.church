import manifest from '../../../../tutorials/manifest.json';

/** Who a video is for. Everyone sees "follow"; the others follow what the person can do in Runsheet. */
export type TutorialAudience = 'follow' | 'roster' | 'edit';

/** Keys of one video in the private store. The version is part of each key, so a new version never breaks an open page. */
export interface TutorialFiles {
  hd: string;
  /** 720p, for phones. */
  sd: string;
  captions: string;
  poster: string;
}

export interface TutorialChapter {
  id: string;
  title: string;
  summary: string;
  /** Where the chapter starts in the full video, in seconds. */
  start: number;
  /** Length of the clip, in seconds. */
  seconds: number;
  /** The chapter shows how it works on a phone. */
  phone: boolean;
  files: TutorialFiles;
}

export interface Tutorial {
  audience: TutorialAudience;
  title: string;
  summary: string;
  seconds: number;
  files: TutorialFiles;
  /** The slide deck, as a PDF. */
  slides: string;
  chapters: TutorialChapter[];
}

export const TUTORIALS = manifest.tutorials as Tutorial[];

/** The tutorials for what this person can do, in the order of the manifest. */
export function tutorialsFor(can: { roster: boolean; edit: boolean }, tutorials: readonly Tutorial[] = TUTORIALS): Tutorial[] {
  return tutorials.filter(({ audience }) => audience === 'follow' || can[audience]);
}

/** Every file key the manifest names. Nothing else in the store can be asked for. */
export function tutorialKeys(tutorials: readonly Tutorial[] = TUTORIALS): Set<string> {
  const of = ({ hd, sd, captions, poster }: TutorialFiles) => [hd, sd, captions, poster];
  return new Set(tutorials.flatMap((tutorial) => [...of(tutorial.files), tutorial.slides, ...tutorial.chapters.flatMap((chapter) => of(chapter.files))]));
}

export const tutorialMediaHref = (key: string): string => `/api/tutorials/media/${key}`;

/** 95 -> "1:35". */
export function clockLabel(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
