/**
 * What Home shows besides the person's roster. Services and changes come from the services list
 * and the seen markers; each section reports its own state so one failing source never blanks Home.
 */
export interface HomeService {
  /** Runsheet channel id. */
  id: number;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
  /** "Sunday Service · 9:00 AM" */
  title: string;
  /** "Main Auditorium · 13 activities, ends 10:46 AM" */
  meta?: string;
  /** The person serves here: their role, or '' when the role is not known. */
  youServe?: string;
  /** "Changed 12 min ago" when there are changes the person has not seen. */
  changed?: string;
  /** Key roles unfilled, as a count when known; planners only. */
  unfilled?: number | boolean;
  /** "Grow" for a runsheet only that team may open. */
  teamOnly?: string;
  href: string;
}

export interface HomeChange {
  id: number;
  title: string;
  /** "Sermon is now 45 min. ... Paolo Reyes, 12 min ago." */
  summary: string;
  href: string;
}

/** At most this many later services on Home; the rest are on Services. */
export const LATER_LIMIT = 4;

/** `incomplete`: some reads failed, so `items` are only what did load and Home says so with Try again. */
export type SectionData<T> = { state: 'ready'; items: T[]; incomplete?: true } | { state: 'error' };
