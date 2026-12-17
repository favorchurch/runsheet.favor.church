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

/** One session of an event card: its own link, with the flags that belong to that session. */
export interface HomeEventSession {
  /** Runsheet channel id. */
  id: number;
  /** "9:00 AM" */
  time: string;
  youServe?: string;
  changed?: string;
  unfilled?: number | boolean;
  teamOnly?: string;
  href: string;
}

/** An explicitly created special event with two or more sessions the person may open. */
export interface HomeEventCard {
  kind: 'event';
  /** Event id, campus and date. */
  key: string;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
  /** "MNL Prayer Night" */
  title: string;
  sessions: HomeEventSession[];
}

/** What the services list holds: a service, or an event's card. */
export type HomeServiceItem = HomeService | HomeEventCard;

export const isEventCard = (item: HomeServiceItem): item is HomeEventCard => 'sessions' in item;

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
