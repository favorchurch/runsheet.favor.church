import { appMcpRoute } from '@/mcp/appMcp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Preview only, for the role proof. Every method is taken, so that a shut address answers the same to each. */
const route = appMcpRoute((app, request) => app.signIn.testPass(request));

export { route as DELETE, route as GET, route as HEAD, route as OPTIONS, route as PATCH, route as POST, route as PUT };
