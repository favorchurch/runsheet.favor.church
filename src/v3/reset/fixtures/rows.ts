import { sectionPlan } from '@/v3/sections/fixtures/rows';
import type { PlanActivity } from '@/lib/v3/plan/types';

const ROWS: Array<[title: string, minutes: number, detail?: string]> = [
  ['Runsheet Huddle', 10, 'Service Producer walks the full flow with all team heads.'],
  ['All-In Huddle', 15, 'Vision, prayer and reminders.'],
  ['All Teams Prep', 5],
  ['Doors Open', 26],
  ['Pre-roll Starts', 4],
  ['Fast Song 1', 5],
  ['Fast Song 2', 5],
  ['Fast Song 3', 5],
  ['MC1', 3, 'Welcome and invite for prayer.'],
  ['Slow Song 1', 10],
  ['Slow Song 2', 10],
  ['MC2', 5, 'Tithes and offerings. Next steps.'],
  ['Just A Minute', 1],
  ['Sermon', 45],
  ['Ministry Time', 10],
  ['Altar Call', 5],
  ['Wrap-up and Announcements', 2],
  ['Pack Down', 15],
];

/** When the `reads`th read of a made-up plan was made: each is newer than the last, as on the real route. */
export const readAt = (loadedAt: string, reads: number) => new Date(Date.parse(loadedAt) + reads * 1000).toISOString();

/** The made-up "Sunday Service" template of the stamped design, 18 activities. */
export const templateRows = (like: PlanActivity): PlanActivity[] =>
  ROWS.map(([title, durationMinutes, detail = ''], order) => ({
    ...like,
    id: 600 + order,
    order,
    title,
    titleText: title,
    durationMinutes,
    detail,
    songItemId: null,
    fields: {},
    people: like.people.map((cell) => ({ ...cell, names: [] })),
    teamNotes: like.teamNotes.map((note) => ({ ...note, value: '' })),
  }));

/** A template with sections, one of which ends at a set time. */
export const sectionTemplateRows = (): PlanActivity[] => sectionPlan('sections', { canEdit: true }).activities.map((row) => ({ ...row, id: row.id + 600 }));
