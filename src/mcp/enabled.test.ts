import { afterEach, describe, expect, it } from '@jest/globals';
import { appMcpOpen } from './enabled';

afterEach(() => {
  delete process.env.APP_MCP;
});

describe('appMcpOpen', () => {
  it.each(['on', 'testers'])('is open when APP_MCP is %j', (value) => {
    process.env.APP_MCP = value;
    expect(appMcpOpen()).toBe(true);
  });

  it.each([undefined, '', 'off', 'On', 'ON', 'true', '1', 'on ', 'tester'])('is shut when APP_MCP is %j', (value) => {
    if (value !== undefined) process.env.APP_MCP = value;
    expect(appMcpOpen()).toBe(false);
  });
});
