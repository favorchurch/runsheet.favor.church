import { appMcpRoute } from '@/mcp/appMcp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/** The change runs inside the page's own POST. */
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** Every method is taken, so that a shut address answers the same to each. */
const route = appMcpRoute(async (app, request, { params }: Context) => app.confirm(request, (await params).id));

export { route as DELETE, route as GET, route as HEAD, route as OPTIONS, route as PATCH, route as POST, route as PUT };
