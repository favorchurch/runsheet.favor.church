import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { Look } from '@/v3/type-controls/look';
import { withLook } from './withLook';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const load = () => import('./LookFixtures');
type Screens = Awaited<ReturnType<typeof load>>;

/**
 * Issue 302 (Green / Classic look, Gold Stamp R2) for /dev/v3/[render]. Each id is R302- plus the stamped
 * capture's name; the capture sets the viewport: phone 390x844, tablet 820x1180, desktop 1440x900.
 * Each render shows its own look from the first paint, whatever look the device saved, and saves nothing.
 * Issue 307's Classic render with the compare toggles (R307-classic-) is here too.
 */
const screens: Record<string, { look: Look; screen: keyof Screens }> = {
  'R302-green-aa-sheet': { look: 'green', screen: 'AaSheetTimeline' },
  'R302-classic-aa-sheet-with-the-look-row-timeline': { look: 'classic', screen: 'AaSheetTimeline' },
  'R302-classic-home': { look: 'classic', screen: 'Home' },
  'R302-classic-services-list': { look: 'classic', screen: 'Services' },
  'R302-classic-roster': { look: 'classic', screen: 'Roster' },
  'R302-classic-roster-leader-team-grid': { look: 'classic', screen: 'RosterLeaderTeamGrid' },
  'R302-classic-sign-in': { look: 'classic', screen: 'SignIn' },
  'R302-classic-timeline': { look: 'classic', screen: 'PlainTimeline' },
  'R307-classic-timeline-toggles': { look: 'classic', screen: 'UndoToggles' },
};

/** The look each fixture ends in. */
export const lookFixtureLooks: Record<string, Look> = Object.fromEntries(Object.entries(screens).map(([id, { look }]) => [id, look]));

export const lookFixtures: Record<string, ComponentType> = Object.fromEntries(
  Object.entries(screens).map(([id, { look, screen }]) => [id, withLook(look, dynamic(() => load().then((m) => m[screen])))]),
);
