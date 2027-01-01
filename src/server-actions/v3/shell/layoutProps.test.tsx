import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import V3Layout from '@/app/(v3)/layout';
import { ownButtonOpen } from '@/mcp/ownButton';
import { endConnectedAssistant, readConnectedAssistants } from '@/server-actions/v3/shell/connectedAssistants';
import type { AppShellProps } from '@/v3/shell/AppShell';

jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('next/headers', () => ({
  headers: jest.fn(async () => new Headers()),
  cookies: jest.fn(async () => ({ get: () => undefined })),
}));
jest.mock('@/v3/signin/gate', () => ({
  resolveV3Gate: jest.fn(async () => ({
    state: 'allowed',
    user: { sub: 'auth0|made-up-1', email: 'test@example.test', contact: { id: 1, fullName: 'Test Person', campusId: 1 } },
  })),
}));
jest.mock('@/mcp/ownButton', () => ({ ownButtonOpen: jest.fn(async () => false) }));
jest.mock('@/server-actions/v3/shell/connectedAssistants', () => ({
  readConnectedAssistants: jest.fn(async () => ({ ok: false })),
  endConnectedAssistant: jest.fn(async () => ({ ok: false })),
}));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/v3/shell/AppShell', () => ({ AppShell: () => null }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: () => null }));
jest.mock('@/v3/offline/OfflineSupport', () => ({ OfflineSupport: () => null }));
jest.mock('@/v3/bridge/RsvpLinkContext', () => ({ RsvpLinkProvider: () => null }));
jest.mock('@/v3/recovery/UpdatePrompt', () => ({ UpdatePrompt: () => null }));

const mockOwnButton = jest.mocked(ownButtonOpen);

async function renderLayoutProps(): Promise<AppShellProps> {
  const root = (await V3Layout({ children: null })) as ReactElement<{ children: ReactElement<AppShellProps> }>;
  return root.props.children.props;
}

beforeEach(() => {
  mockOwnButton.mockReset();
  mockOwnButton.mockResolvedValue(false);
});

afterEach(() => {
  delete process.env.APP_MCP;
  delete process.env.RUNSHEET_MCP_ENABLED;
});

describe('V3Layout assistant props', () => {
  it('says when the layout was read, which tells a refresh from the same layout shown again', async () => {
    const before = new Date().toISOString();
    const { readAt } = await renderLayoutProps();
    expect(readAt! >= before && readAt! <= new Date().toISOString()).toBe(true);
  });

  it('omits assistants when APP_MCP is unset and keeps connectAi tied to RUNSHEET_MCP_ENABLED', async () => {
    const props = await renderLayoutProps();
    expect(mockOwnButton).toHaveBeenCalledTimes(1);
    expect(props.ownButton).toBe(false);
    expect(props.assistants).toBeUndefined();
    expect(props.connectAi).toBe(false);
  });

  it('passes assistants to every allowed person when APP_MCP is testers even when ownButton is false', async () => {
    process.env.APP_MCP = 'testers';
    mockOwnButton.mockResolvedValue(false);

    const props = await renderLayoutProps();
    expect(mockOwnButton).toHaveBeenCalledTimes(1);
    expect(props.ownButton).toBe(false);
    expect(props.assistants).toEqual({ read: readConnectedAssistants, end: endConnectedAssistant });
    expect(props.connectAi).toBe(false);
  });

  it('passes ownButton true and keeps connectAi tied to RUNSHEET_MCP_ENABLED', async () => {
    process.env.APP_MCP = 'testers';
    process.env.RUNSHEET_MCP_ENABLED = 'true';
    mockOwnButton.mockResolvedValue(true);

    const props = await renderLayoutProps();
    expect(props.ownButton).toBe(true);
    expect(props.assistants).toEqual({ read: readConnectedAssistants, end: endConnectedAssistant });
    expect(props.connectAi).toBe(true);
  });
});
