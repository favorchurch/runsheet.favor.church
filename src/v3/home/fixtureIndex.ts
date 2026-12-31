import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';

// Loaded on demand: these fixtures import their stylesheets, which Jest cannot parse, and the
// registry is imported by tests that never render them.
const home = () => import('./fixtures');
const roster = () => import('@/v3/roster/fixtures');
const gestures = () => import('./gestureFixtures');
const homeDay = () => import('./homeDayFixtures');
const globalHome = () => import('./globalHomeFixtures');

/** Home and Roster renders (SPEC section 9) for /dev/v3/[render]. */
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
  'cards-event-home': dynamic(() => home().then((m) => m.HomeEventCards)),
  'home-error': dynamic(() => home().then((m) => m.HomeError)),
  // Home R1: the next service day
  'home-day': dynamic(() => homeDay().then((m) => m.HomeDayTypical)),
  'home-day-live': dynamic(() => homeDay().then((m) => m.HomeDayLive)),
  'home-day-long': dynamic(() => homeDay().then((m) => m.HomeDayLong)),
  'home-day-blank': dynamic(() => homeDay().then((m) => m.HomeDayBlank)),
  'home-day-mixed': dynamic(() => homeDay().then((m) => m.HomeDayMixed)),
  'home-day-none': dynamic(() => homeDay().then((m) => m.HomeDayNone)),
  'home-day-error': dynamic(() => homeDay().then((m) => m.HomeDayError)),
  // Issue 543 C: a Global card on Home.
  'F543-c-home': dynamic(() => globalHome().then((m) => m.GlobalHome)),
  'F543-c-home-classic': withLook('classic', dynamic(() => globalHome().then((m) => m.GlobalHome))),
  'F543-c-home-brisbane': dynamic(() => globalHome().then((m) => m.GlobalHomeBrisbane)),
  'F543-c-home-live': dynamic(() => globalHome().then((m) => m.GlobalHomeLive)),
  'F543-c-home-offline': dynamic(() => globalHome().then((m) => m.GlobalHomeOffline)),
  'F625-home': dynamic(() => globalHome().then((m) => m.GlobalHomeAwaiting)),
  'F625-home-brisbane': dynamic(() => globalHome().then((m) => m.GlobalHomeAwaitingBrisbane)),
  M05: dynamic(() => roster().then((m) => m.RosterDefault)),
  D03: dynamic(() => roster().then((m) => m.RosterDefault)),
  T05: dynamic(() => roster().then((m) => m.RosterDefault)),
  M06: dynamic(() => roster().then((m) => m.RosterAssignmentPending)),
  M07: dynamic(() => roster().then((m) => m.RosterDeclineReasonError)),
  M08: dynamic(() => roster().then((m) => m.RosterResponseSending)),
  M09: dynamic(() => roster().then((m) => m.RosterResponseFailed)),
  'home-cancel-refused': dynamic(() => gestures().then((m) => m.HomeCancelRefused)),
  'roster-decline-refused': dynamic(() => roster().then((m) => m.RosterDeclineRefused)),
  'roster-decline-refused-row': dynamic(() => roster().then((m) => m.RosterDeclineRefusedRow)),
  'roster-unknown-failure': dynamic(() => roster().then((m) => m.RosterUnknownFailure)),
  'roster-unknown-failure-row': dynamic(() => roster().then((m) => m.RosterUnknownFailureRow)),
  'roster-same-day-failure': dynamic(() => roster().then((m) => m.RosterSameDayFailure)),
  'roster-retryable': dynamic(() => roster().then((m) => m.RosterResponseRetryable)),
  'roster-retryable-row': dynamic(() => roster().then((m) => m.RosterResponseRetryableRow)),
  'roster-cancel-refused': dynamic(() => roster().then((m) => m.RosterCancelRefused)),
  'roster-cancel-refused-row': dynamic(() => roster().then((m) => m.RosterCancelRefusedRow)),
  'roster-past-service': dynamic(() => roster().then((m) => m.RosterPastServiceFailed)),
  'roster-past-service-row': dynamic(() => roster().then((m) => m.RosterPastServiceRow)),
  'roster-changed': dynamic(() => roster().then((m) => m.RosterChangedFailed)),
  'roster-changed-row': dynamic(() => roster().then((m) => m.RosterChangedRow)),
  M11: dynamic(() => roster().then((m) => m.RosterFilterEmpty)),
  'roster-offline': dynamic(() => roster().then((m) => m.RosterOffline)),
  'roster-empty': dynamic(() => roster().then((m) => m.RosterEmpty)),
  'roster-error': dynamic(() => roster().then((m) => m.RosterError)),
  // Assignment gestures and hints (SPEC 14.7, 14.8)
  'MG-19': dynamic(() => gestures().then((m) => m.GestureTipAssignments)),
  'MG-20': dynamic(() => gestures().then((m) => m.AssignmentPartial)),
  'MG-21': dynamic(() => gestures().then((m) => m.AssignmentArmed)),
  'MG-22': dynamic(() => gestures().then((m) => m.AssignmentSending)),
  'MG-23': dynamic(() => gestures().then((m) => m.AssignmentSending)),
  'MG-24': dynamic(() => gestures().then((m) => m.AssignmentConfirmed)),
  'MG-25': dynamic(() => gestures().then((m) => m.AssignmentFailed)),
  'MG-26': dynamic(() => gestures().then((m) => m.AssignmentDeclineRevealed)),
  'MG-27': dynamic(() => gestures().then((m) => m.DeclineWithReason)),
  'MG-28': dynamic(() => gestures().then((m) => m.DeclineReasonRequired)),
  'MG-29': dynamic(() => gestures().then((m) => m.DeclineNoReason)),
  'MG-30': dynamic(() => gestures().then((m) => m.AssignmentOfflineSwipe)),
  'MG-31': dynamic(() => gestures().then((m) => m.HomeSwipe)),
  'MG-44': dynamic(() => gestures().then((m) => m.ReducedMotionTip)),
  'MG-D5': dynamic(() => roster().then((m) => m.RosterDefault)),
  'MG-T4': dynamic(() => gestures().then((m) => m.AssignmentArmedTablet)),
  'MG-T5': dynamic(() => gestures().then((m) => m.DeclineWithReason)),
};
