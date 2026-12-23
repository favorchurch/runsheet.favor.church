import { searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { leaderPost } from '../leaderPost';

export const dynamic = 'force-dynamic';

/** searchLeaderPicker outside the server action queue. The search text travels in the body, never the address. */
export function POST(request: Request) {
  return leaderPost(request, (body) => searchLeaderPicker(body as Parameters<typeof searchLeaderPicker>[0]));
}
