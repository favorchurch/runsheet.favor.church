import 'server-only';

/** Off unless this is set, so `/mcp` answers nothing and Connect AI is not offered until it is wanted. Read per request. */
export const mcpEnabled = (): boolean => process.env.RUNSHEET_MCP_ENABLED === 'true';
