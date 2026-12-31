import type { LeaderReadResult, PickerResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import type { LeaderEditServices } from './editTypes';

const post = (path: 'grid' | 'people' | 'send', body: unknown, init?: RequestInit) =>
  fetch(`/api/v3/roster/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'same-origin',
    ...init,
  }).then((response) => response.json());

/**
 * The app's editor reads and writes. Each rechecks who leads the team. The writes are server actions.
 * The two reads are POST routes, because Next runs a page's server actions one at a time and a read
 * must not wait behind a save. `sendAway` is the same writes for a page that may be going away. No write
 * leaves once somebody else has the device: the queue that holds them outlives the page they were made on.
 */
export const LIVE_EDIT_SERVICES: LeaderEditServices = {
  grid: (input) => post('grid', input) as Promise<LeaderReadResult<TeamGrid>>,
  people: (input) => post('people', input) as Promise<LeaderReadResult<PickerResult>>,
  assign: (input) => sendAsMine(() => assignLeaderPerson(input)),
  remove: (input) => sendAsMine(() => removeLeaderAssignment(input)),
  move: (input) => sendAsMine(() => moveLeaderAssignment(input)),
  resend: (input) => sendAsMine(() => resendLeaderConfirmation(input)),
  markAccepted: (input) => sendAsMine(() => markLeaderAssignmentAccepted(input)),
  sendAway: (changes) =>
    sendAsMine(() => post('send', { changes }, { keepalive: true })).then((answer) =>
      // A refusal of the whole request (another origin, a bad body) is each change's answer.
      answer.ok ? answer.results : changes.map(() => answer),
    ),
};
