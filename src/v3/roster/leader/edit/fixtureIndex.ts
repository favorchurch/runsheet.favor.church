import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets Jest cannot parse.
const edit = () => import('./fixtures');

/** Leader editor renders (R3c) for /dev/v3/[render]. Fixture data only; no server action is called. */
export const rosterLeaderEditFixtures: Record<string, ComponentType> = {
  'RL-picker': dynamic(() => edit().then((m) => m.PickerOpen)),
  'RL-quick-picker': dynamic(() => edit().then((m) => m.QuickPicker)),
  'RL-quick-actions': dynamic(() => edit().then((m) => m.QuickActions)),
  'RL-team-editing': dynamic(() => edit().then((m) => m.TeamEditing)),
  'RL-member-editing': dynamic(() => edit().then((m) => m.MemberEditing)),
  'RL-member-blackout': dynamic(() => edit().then((m) => m.MemberBlackedOut)),
  'RL-picker-shared': dynamic(() => edit().then((m) => m.PickerShared)),
  'RL-picker-guest': dynamic(() => edit().then((m) => m.PickerGuest)),
  'RL-picker-none': dynamic(() => edit().then((m) => m.PickerNone)),
  'RL-picker-warning': dynamic(() => edit().then((m) => m.ReviewConflict)),
  'RL-picker-confirm': dynamic(() => edit().then((m) => m.ReviewAdd)),
  'RL-actions': dynamic(() => edit().then((m) => m.ActionsPending)),
  'RL-actions-accepted': dynamic(() => edit().then((m) => m.ActionsAccepted)),
  'RL-actions-declined': dynamic(() => edit().then((m) => m.ActionsDeclined)),
  'RL-move': dynamic(() => edit().then((m) => m.MoveWhere)),
  'RL-review': dynamic(() => edit().then((m) => m.MoveReview)),
  'RL-remove': dynamic(() => edit().then((m) => m.RemoveReview)),
  'RL-saving': dynamic(() => edit().then((m) => m.WriteSaving)),
  'RL-write-refused': dynamic(() => edit().then((m) => m.WriteRefused)),
  'RL-save-offline': dynamic(() => edit().then((m) => m.WriteOffline)),
  'RL-member-assign': dynamic(() => edit().then((m) => m.MemberTime)),
  'RL-member-position': dynamic(() => edit().then((m) => m.MemberPosition)),
  'RL-added': dynamic(() => edit().then((m) => m.AfterAdd)),
  'RL-midday': dynamic(() => edit().then((m) => m.MiddayPicker)),
  'RL-independent': dynamic(() => edit().then((m) => m.AfterMidday)),
  'RL-person-save': dynamic(() => edit().then((m) => m.AfterMemberSave)),
  'FR-saving': dynamic(() => edit().then((m) => m.WriteSaving)),
  'FR-failed': dynamic(() => edit().then((m) => m.WriteRefused)),
  'FR-three': dynamic(() => edit().then((m) => m.ThreeInARow)),
  'FR-saving-member': dynamic(() => edit().then((m) => m.MemberSaving)),
  'FR-failures': dynamic(() => edit().then((m) => m.WriteFailures)),
  'FR-removing': dynamic(() => edit().then((m) => m.Removing)),
  'FR-moving': dynamic(() => edit().then((m) => m.Moving)),
  'FR-leaving-member': dynamic(() => edit().then((m) => m.MemberLeaving)),
};
