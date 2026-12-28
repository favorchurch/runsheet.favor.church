import { handleMcp } from '@/mcp/app';
import { appMcp } from '@/mcp/appMcp';
import { appMcpOpen, mcpEnabled } from '@/mcp/enabled';
import { laneOf } from '@/mcp/lane';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/** There is no page and no stream here, only messages. */
const postOnly = (): Response => new Response(null, { status: 405, headers: { Allow: 'POST' } });

export { postOnly as GET, postOnly as HEAD };

/** While the app's own sign-in is shut, an app pass goes on without its bearer, so that nothing behind this reads it. */
function withoutBearer(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  return new Request(request.url, { method: request.method, headers });
}

/**
 * The protocol: one message in, one answer out. A sign-in token goes to the handler Rock checks it for. Everything else
 * goes to the shared handler while the app's own sign-in is open.
 */
export const POST = (request: Request): Response | Promise<Response> => {
  const lane = laneOf(request);
  if (lane !== 'relay' && appMcpOpen()) return appMcp().mcp(request);
  if (!mcpEnabled()) return new Response(null, { status: 404 });
  return handleMcp(lane === 'app' ? withoutBearer(request) : request);
};
