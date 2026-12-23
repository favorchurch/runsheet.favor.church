import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { RsvpLinkProvider } from '@/v3/bridge/RsvpLinkContext';
import V3Layout from '../../layout';

jest.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: async () => ({ state: 'allowed', user: {} }) }));
jest.mock('@/lib/runsheetChannelAccess', () => ({ runsheetHomeCampus: () => null }));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn() }));
jest.mock('@/v3/offline/OfflineSupport', () => ({ OfflineSupport: () => null }));
jest.mock('@/v3/recovery/UpdatePrompt', () => ({ UpdatePrompt: () => null }));
jest.mock('@/v3/shell/AppShell', () => ({ AppShell: () => null }));
jest.mock('@/v3/shell/shellUser', () => ({ toShellUser: () => ({}) }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: () => null }));
jest.mock('@/v3/signin/SignInScreen', () => ({ SignInScreen: () => null }));

const before = { RSVP_LINK_ENABLED: process.env.RSVP_LINK_ENABLED, VERCEL_ENV: process.env.VERCEL_ENV };
const set = (key: keyof typeof before, value: string | undefined) => {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};
afterEach(() => {
  set('RSVP_LINK_ENABLED', before.RSVP_LINK_ENABLED);
  set('VERCEL_ENV', before.VERCEL_ENV);
});

/** The provider the layout wraps the page in, wherever it sits in the tree. */
function provider(node: ReactNode): ReactElement<{ teamUrl: string | null; children: ReactNode }> | null {
  if (Array.isArray(node)) return node.map(provider).find(Boolean) ?? null;
  if (!node || typeof node !== 'object' || !('props' in node)) return null;
  const element = node as ReactElement<{ teamUrl: string | null; children: ReactNode }>;
  return element.type === RsvpLinkProvider ? element : provider(element.props.children);
}

const LIVE = 'https://rsvp.favor.church/team';
const PREVIEW = 'https://preview.rsvp.favor.church/team';

describe('the (v3) layout', () => {
  it.each([
    ['true', 'production', LIVE],
    ['true', 'preview', PREVIEW],
    ['true', undefined, PREVIEW],
    ['TRUE', 'production', null],
    ['false', 'production', null],
    [undefined, 'production', null],
  ])('with RSVP_LINK_ENABLED=%s and VERCEL_ENV=%s hands the screens %s', async (flag, env, teamUrl) => {
    set('RSVP_LINK_ENABLED', flag);
    set('VERCEL_ENV', env);
    const found = provider(await V3Layout({ children: 'page' }));
    expect(found?.props).toMatchObject({ teamUrl, children: 'page' });
  });
});
