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
  /** The person's role when they serve at this service. */
  youServe?: string;
  /** "Changed 12 min ago" when there are changes the person has not seen. */
  changed?: string;
  /** Key roles unfilled; planners only. */
  unfilled?: number;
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

export type SectionData<T> = { state: 'ready'; items: T[] } | { state: 'error' };
