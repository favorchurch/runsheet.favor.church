import { randomBytes } from 'node:crypto';
import { connectPage, connectPageCsp, isPageRequest } from '@/connect-ai/connect-page';
import { handleMcp } from '@/mcp/app';
import { mcpEnabled } from '@/mcp/enabled';
import { laneOf } from '@/mcp/lane';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

const off = () => new Response(null, { status: 404 });

/**
 * A person's browser gets the page for choosing an assistant. Any other GET is refused, so an assistant is never handed
 * a page as its server. The page reads no session and says nothing about the person.
 */
export function GET(request: Request): Response {
  if (!mcpEnabled()) return off();
  if (!isPageRequest(request)) return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const nonce = randomBytes(16).toString('base64');
  return new Response(request.method === 'HEAD' ? null : connectPage({ nonce }), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': connectPageCsp(nonce),
      'Cache-Control': 'private, no-store',
      Vary: 'Accept, Authorization',
    },
  });
}

/**
 * The app lane is not open yet. Its request goes on without the bearer, so it is answered as an unusable one is and the
 * key is read by nothing behind this.
 */
function withoutBearer(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  return new Request(request.url, { method: request.method, headers });
}

/** The protocol: one message in, one answer out. The caller's own bearer token is the only identity it takes. */
export const POST = (request: Request): Response | Promise<Response> => {
  if (!mcpEnabled()) return off();
  return handleMcp(laneOf(request) === 'app' ? withoutBearer(request) : request);
};
