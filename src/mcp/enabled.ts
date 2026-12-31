import 'server-only';

/** Off unless this is set, so `/mcp` answers no sign-in token and Connect AI is not offered until it is wanted. Read per request. */
export const mcpEnabled = (): boolean => process.env.RUNSHEET_MCP_ENABLED === 'true';

/**
 * Whether Runsheet's own sign-in for assistants is mounted at all. Unset and every other value leave it shut. Who it is
 * open to and which steps are open is the shared code's own reading of the same settings. Read per request.
 */
export const appMcpOpen = (): boolean => process.env.APP_MCP === 'on' || process.env.APP_MCP === 'testers';
