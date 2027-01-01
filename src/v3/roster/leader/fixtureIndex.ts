import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets Jest cannot parse.
const leader = () => import('./fixtures');
const roster = () => import('@/v3/roster/fixtures');

/** Leader Roster renders (R3c) for /dev/v3/[render]. Fixture data only; no server action is called. */
export const rosterLeaderFixtures: Record<string, ComponentType> = {
  'RL-team-phone': dynamic(() => leader().then((m) => m.LeaderTeamGrid)),
  'RL-team-desktop': dynamic(() => leader().then((m) => m.LeaderTeamGrid)),
  'RL-beside': dynamic(() => leader().then((m) => m.LeaderTeamGrid)),
  'RL-long-names': dynamic(() => leader().then((m) => m.LeaderTeamLongNames)),
  'RL-edit': dynamic(() => leader().then((m) => m.LeaderTeamEdit)),
  'RL-past': dynamic(() => leader().then((m) => m.LeaderTeamPast)),
  'RL-jump': dynamic(() => leader().then((m) => m.LeaderTeamJump)),
  'RL-campus': dynamic(() => leader().then((m) => m.LeaderTeamBrisbane)),
  'RL-team-only': dynamic(() => leader().then((m) => m.LeaderTeamOnly)),
  'RL-brisbane-only': dynamic(() => leader().then((m) => m.LeaderTeamBrisbaneOnly)),
  'RL-loading': dynamic(() => leader().then((m) => m.LeaderTeamLoading)),
  'RL-empty': dynamic(() => leader().then((m) => m.LeaderTeamEmpty)),
  'RL-error': dynamic(() => leader().then((m) => m.LeaderTeamError)),
  'RL-refused': dynamic(() => leader().then((m) => m.LeaderTeamRefused)),
  'RL-offline': dynamic(() => leader().then((m) => m.LeaderTeamOffline)),
  'RL-member-phone': dynamic(() => leader().then((m) => m.LeaderMember)),
  'RL-member-desktop': dynamic(() => leader().then((m) => m.LeaderMember)),
  'RL-blackout': dynamic(() => leader().then((m) => m.LeaderMemberBlackout)),
  'RL-member-edit': dynamic(() => leader().then((m) => m.LeaderMemberEdit)),
  'RL-overlap': dynamic(() => leader().then((m) => m.LeaderMemberOverlap)),
  'RL-personal': dynamic(() => leader().then((m) => m.LeaderMine)),
  'RL-selected': dynamic(() => leader().then((m) => m.LeaderMineSelected)),
  'RL-setup-team': dynamic(() => leader().then((m) => m.LeaderSetUpTeam)),
  'RL-setup-edit': dynamic(() => leader().then((m) => m.LeaderSetUpEdit)),
  'RL-setup-member': dynamic(() => leader().then((m) => m.LeaderSetUpMember)),
  'RL-setup-mine': dynamic(() => leader().then((m) => m.LeaderSetUpMine)),
  'RL-volunteer': dynamic(() => roster().then((m) => m.RosterDefault)),
};
