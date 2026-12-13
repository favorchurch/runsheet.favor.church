import { extractChannelDate, extractChannelTitleDisplay, formatChannelDateSortKey } from './runsheetDate';
import { extractRunsheetCampuses, type RunsheetCampusCode } from './runsheetCampus';

export const MAX_ONE_OFF_SESSIONS = 20;
const MAX_ROCK_RUNSHEET_NAME_LENGTH = 100;
const ONE_OFF_TITLE_MARKER = ' [One-off event]';

export function isStandaloneOneOffRunsheet(channelName: string): boolean {
  return extractChannelTitleDisplay(channelName).endsWith(ONE_OFF_TITLE_MARKER);
}

export const ONE_OFF_CAMPUS_CLOCK: Record<RunsheetCampusCode, string> = {
  MNL: 'Manila (Asia/Manila)',
  BNE: 'Brisbane (Australia/Brisbane)',
  SEL: 'Seoul (Asia/Seoul)',
};

export type OneOffSession = { time: string; title: string };

export function planOneOffSessions(
  name: string,
  campus: RunsheetCampusCode,
  date: string,
  times: readonly string[],
): { sessions: OneOffSession[]; error?: never } | { error: string; sessions?: never } {
  const eventName = name.trim().replace(/\s+/g, ' ');
  if (!eventName || eventName.length > 120 || eventName.includes('//')) {
    return { error: 'Enter an event name up to 120 characters without double slashes.' };
  }
  if (extractChannelDate(eventName)) {
    return { error: 'Put the date in Event date rather than in the event name.' };
  }
  const markers = extractRunsheetCampuses(eventName);
  if (markers.some((marker) => marker !== campus)) {
    return { error: 'The event name names another campus. Update the name or select that campus.' };
  }
  const localDate = new Date(`${date}T12:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(localDate.getTime()) || formatChannelDateSortKey(localDate) !== date) {
    return { error: 'Choose a valid event date.' };
  }
  if (times.length === 0 || times.length > MAX_ONE_OFF_SESSIONS || times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return { error: 'Enter a valid start time for each session.' };
  }
  if (new Set(times).size !== times.length) {
    return { error: 'Each session needs a different start time.' };
  }

  const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(localDate);
  const nameWithCampus = markers.length ? eventName : `${campus} ${eventName}`;
  const sessions = [...times].sort().map((time) => {
    const [hour, minute] = time.split(':');
    const hours = Number(hour);
    const label = `${hours % 12 || 12}${minute === '00' ? '' : `:${minute}`}${hours < 12 ? 'AM' : 'PM'}`;
    return { time, title: `${nameWithCampus}${ONE_OFF_TITLE_MARKER} // ${dateLabel} // ${label}` };
  });
  const longestTitle = Math.max(...sessions.map(({ title }) => title.length));
  if (longestTitle > MAX_ROCK_RUNSHEET_NAME_LENGTH) {
    const allowedNameLength = eventName.length - (longestTitle - MAX_ROCK_RUNSHEET_NAME_LENGTH);
    return { error: `Shorten the event name to ${allowedNameLength} characters or fewer for these sessions.` };
  }
  return { sessions };
}
