import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import type { LeaderEditServices } from './editTypes';

/** The app's editor reads and writes: the server actions, each of which rechecks who leads the team. */
export const LIVE_EDIT_SERVICES: LeaderEditServices = {
  grid: getLeaderTeamGrid,
  people: searchLeaderPicker,
  assign: assignLeaderPerson,
  remove: removeLeaderAssignment,
  move: moveLeaderAssignment,
  resend: resendLeaderConfirmation,
  markAccepted: markLeaderAssignmentAccepted,
};
