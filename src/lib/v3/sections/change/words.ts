/** A section's set time, and a change to it, in plain words. The stored form never shows. */
import { formatDuration } from '@/lib/v3/plan/duration';
import { parseSection, type SectionTiming } from '@/lib/v3/plan/sections';
import { formatClock } from '@/v3/workspace/model';

/** "9:15 AM" on this runsheet, or relative to its start where the start is not known. */
function endWords(minutes: number, startMinutes: number | undefined): string {
  return startMinutes === undefined ? `${formatDuration(minutes)} after the start` : formatClock(startMinutes + minutes);
}

/** A stored SECTION value as a person reads it. */
export function sectionWords(value: string | null | undefined, startMinutes?: number): string {
  const timing = parseSection(value);
  if (!timing) return 'Not a section';
  if (timing.kind === 'none') return 'No set time';
  return timing.kind === 'end' ? `Ends ${endWords(timing.minutes, startMinutes)}` : formatDuration(timing.minutes);
}

function timedSuffix(timing: SectionTiming, startMinutes: number | undefined): string {
  if (timing.kind === 'none') return '';
  return timing.kind === 'end' ? `, ends ${endWords(timing.minutes, startMinutes)}` : `, ${formatDuration(timing.minutes)}`;
}

/** The line version history shows for one change of a row's SECTION value. `title` is plain text. */
export function sectionSummary(title: string, before: string | null | undefined, after: string | null | undefined, startMinutes?: number): string {
  const name = title.trim() ? `"${title.trim()}"` : 'an activity';
  const from = parseSection(before);
  const to = parseSection(after);
  if (!to) return `Converted ${name} to an activity`;
  if (!from) return `Converted ${name} to a section${timedSuffix(to, startMinutes)}`;
  if (to.kind === 'none') return `Removed the section time on ${name}`;
  const time = to.kind === 'end' ? `end ${endWords(to.minutes, startMinutes)}` : formatDuration(to.minutes);
  return `Set section time on ${name} to ${time}`;
}
