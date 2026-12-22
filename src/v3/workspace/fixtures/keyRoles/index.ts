import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Issue 301 role picker renders, R301-<stamped scene> for /dev/v3/[render]. */
export const keyRoleFixtures: Record<string, ComponentType> = {
  'R301-picker-open-on-worship-leaders': dynamic(() => screens().then((m) => m.PickerOnWorshipLeaders)),
  'R301-picker-on-an-unfilled-role': dynamic(() => screens().then((m) => m.PickerOnUnfilledRole)),
  'R301-added-toast': dynamic(() => screens().then((m) => m.PickerAfterAdding)),
  'R301-timeline-same-picker-in-the-key-roles-column': dynamic(() => screens().then((m) => m.PickerInTimeline)),
  'R301-rock-is-reading-the-team-loading': dynamic(() => screens().then((m) => m.PickerReadingTeam)),
  'R301-rock-refuses-a-change-add-someone-to-see-it': dynamic(() => screens().then((m) => m.PickerRefused)),
};
