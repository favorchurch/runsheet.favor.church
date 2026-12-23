import { getLeaderTeamGrid } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { leaderPost } from '../leaderPost';

export const dynamic = 'force-dynamic';

/** getLeaderTeamGrid outside the server action queue: it checks who is asking and which team they lead. */
export function POST(request: Request) {
  return leaderPost(request, (body) => getLeaderTeamGrid(body as Parameters<typeof getLeaderTeamGrid>[0]));
}
