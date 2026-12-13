import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import their stylesheets, which Jest cannot parse, and the
// registry is imported by tests that never render them.
const home = () => import('./fixtures');
const roster = () => import('@/v3/roster/fixtures');

/** Home and Roster renders (SPEC section 9) for /dev/v3/[render]. M01 replaces the shell's stand-in Home. */
export const homeRosterFixtures: Record<string, ComponentType> = {
  M01: dynamic(() => home().then((m) => m.HomeVolunteer)),
  D02: dynamic(() => home().then((m) => m.HomeVolunteer)),
  T01: dynamic(() => home().then((m) => m.HomeVolunteer)),
  S01: dynamic(() => home().then((m) => m.HomeVolunteer)),
  M02: dynamic(() => home().then((m) => m.HomePlannerServes)),
  D01: dynamic(() => home().then((m) => m.HomePlannerServes)),
  M03: dynamic(() => home().then((m) => m.HomeViewOnly)),
  M04: dynamic(() => home().then((m) => m.HomePlannerNoAssignments)),
  M10: dynamic(() => home().then((m) => m.HomeOffline)),
  'home-error': dynamic(() => home().then((m) => m.HomeError)),
  M05: dynamic(() => roster().then((m) => m.RosterDefault)),
  D03: dynamic(() => roster().then((m) => m.RosterDefault)),
  T05: dynamic(() => roster().then((m) => m.RosterDefault)),
  M06: dynamic(() => roster().then((m) => m.RosterAssignmentPending)),
  M07: dynamic(() => roster().then((m) => m.RosterDeclineReasonError)),
  M08: dynamic(() => roster().then((m) => m.RosterResponseSending)),
  M09: dynamic(() => roster().then((m) => m.RosterResponseFailed)),
  M11: dynamic(() => roster().then((m) => m.RosterFilterEmpty)),
  'roster-offline': dynamic(() => roster().then((m) => m.RosterOffline)),
  'roster-empty': dynamic(() => roster().then((m) => m.RosterEmpty)),
  'roster-error': dynamic(() => roster().then((m) => m.RosterError)),
};
