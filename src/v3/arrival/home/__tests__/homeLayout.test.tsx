import { isValidElement, type ReactElement, type ReactNode } from 'react';
import V3Layout from '@/app/(v3)/layout';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { RsvpLinkProvider } from '@/v3/bridge/RsvpLinkContext';
import { HomeStage } from '../HomeStage';

const USER = { sub: 'auth0|made-up-1', contact: { id: 4021, fullName: 'Test Person', campusId: 1 }, rolesMap: {} };

jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: async () => ({ state: 'allowed', user: USER }) }));
jest.mock('@/mcp/ownButton', () => ({ ownButtonOpen: async () => false }));
jest.mock('@/server-actions/v3/shell/connectedAssistants', () => ({ readConnectedAssistants: jest.fn(), endConnectedAssistant: jest.fn() }));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn() }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: () => null }));

type Element = ReactElement<{ children?: ReactNode; confirmed?: unknown }>;

function find(node: ReactNode, type: unknown): Element | null {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean) ?? null;
  if (!isValidElement(node)) return null;
  const element = node as Element;
  return element.type === type ? element : find(element.props.children, type);
}

it('gives the shell the confirmed person with the stamp of their access, and puts the page under the Home stage', async () => {
  const page = <p>the page</p>;
  const root = (await V3Layout({ children: page })) as Element;
  const shell = root.props.children as Element;
  expect(shell.props.confirmed).toEqual({ personId: 4021, campuses: [], accessStamp: viewerStamp(USER as never) });
  expect(find(find(shell, HomeStage)?.props.children, RsvpLinkProvider)?.props.children).toBe(page);
});
