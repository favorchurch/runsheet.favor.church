/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { renderToString as RenderToString } from 'react-dom/server';
import { usePathname } from 'next/navigation';
import { Avatar } from '@/v3/ui';
import { AppShell, type AppShellProps } from '../AppShell';
import { PageHeader } from '../PageHeader';
import { RAIL_COOKIE } from '../railPreference';
import type { ShellUser } from '../shellUser';

jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));
const mockPathname = jest.mocked(usePathname);

const PHOTO = '/api/v3/me/photo?v=7';
const USER: ShellUser = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test', photo: PHOTO };
const ACCOUNT = 'Account: Bea Villanueva';

let renderToString: typeof RenderToString;

beforeAll(async () => {
  // jsdom has neither global, and React's server build reads them as it loads. The stand-in channel holds
  // no handles, since a real MessageChannel would keep Jest running. Nothing here relies on messages.
  class NoopChannel {
    port1 = { onmessage: null, postMessage() {}, close() {} };
    port2 = { onmessage: null, postMessage() {}, close() {} };
  }
  const util = await import('node:util');
  Object.assign(globalThis, { MessageChannel: NoopChannel, TextEncoder: util.TextEncoder, TextDecoder: util.TextDecoder });
  ({ renderToString } = await import('react-dom/server'));
});

function shell(user: ShellUser = USER, props: Partial<AppShellProps> = {}) {
  return (
    <AppShell user={user} {...props}>
      <PageHeader title="Home" />
      <p>Page body</p>
    </AppShell>
  );
}

const pictures = () => Array.from(document.querySelectorAll<HTMLImageElement>('img.v3-photo'));
const accountButtons = () => screen.getAllByRole('button', { name: ACCOUNT });

/**
 * Server markup of the shell, hydrated into a fresh container. `settle` changes the rail's picture first,
 * as a request that finished before any script ran would: no event reaches React, only the element's state.
 */
async function hydrateServerMarkup(settle: (picture: HTMLImageElement) => void) {
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.innerHTML = renderToString(shell());
  const early = container.querySelector<HTMLImageElement>('img.v3-photo')!;
  expect(early).toHaveAttribute('data-state', 'pending');
  settle(early);
  const root = hydrateRoot(container, shell());
  await act(async () => {});
  const hydrationErrors = errors.mock.calls.map((args) => String(args[0])).filter((message) => /hydrat/i.test(message));
  return {
    container,
    early,
    hydrationErrors,
    cleanup: () => {
      root.unmount();
      container.remove();
      errors.mockRestore();
    },
  };
}

beforeEach(() => {
  mockPathname.mockReturnValue('/');
  document.cookie = `${RAIL_COOKIE}=; path=/; max-age=0`;
});

describe('profile photo in the shell', () => {
  it('draws the photo in the rail account button and the top bar, and each one stays hidden until it loads', () => {
    render(shell());
    expect(accountButtons()).toHaveLength(2);
    for (const button of accountButtons()) {
      expect(button.querySelector('img.v3-photo')).toHaveAttribute('data-state', 'pending');
    }
    expect(pictures()).toHaveLength(2);
  });

  it('shows the photo once it loads, decorative, with the initials under it and the accessible names unchanged', () => {
    render(shell());
    for (const picture of pictures()) {
      fireEvent.load(picture);
      expect(picture).toHaveAttribute('data-state', 'loaded');
      expect(picture).toHaveAttribute('alt', '');
    }
    for (const button of accountButtons()) {
      expect(within(button).getByText('BV')).toBeInTheDocument();
    }
    expect(accountButtons()).toHaveLength(2);
  });

  it('keeps the photo in the collapsed rail', () => {
    render(shell(USER, { initialCollapsed: true }));
    expect(document.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    const rail = screen.getByRole('complementary', { name: 'Sidebar' });
    fireEvent.load(rail.querySelector('img.v3-photo')!);
    expect(rail.querySelector('img.v3-photo')).toHaveAttribute('data-state', 'loaded');
  });

  it('shows the photo in the Account sheet', () => {
    render(shell());
    fireEvent.click(accountButtons()[0]);
    const sheet = screen.getByRole('dialog', { name: 'Account' });
    const picture = sheet.querySelector('img.v3-photo');
    expect(picture).toHaveAttribute('src', PHOTO);
    fireEvent.load(picture!);
    expect(picture).toHaveAttribute('data-state', 'loaded');
  });

  it('takes a failed picture out, leaving the initials and the accessible name', () => {
    render(shell());
    fireEvent.error(pictures()[0]);
    expect(pictures()).toHaveLength(1);
    expect(accountButtons()).toHaveLength(2);
    expect(within(accountButtons()[0]).getByText('BV')).toBeInTheDocument();
    fireEvent.error(pictures()[0]);
    expect(pictures()).toHaveLength(0);
  });

  it('takes out a picture that failed before React hydrated, and leaves no broken picture behind', async () => {
    const hydrated = await hydrateServerMarkup((early) => {
      Object.defineProperty(early, 'complete', { configurable: true, value: true });
      Object.defineProperty(early, 'naturalWidth', { configurable: true, value: 0 });
    });
    try {
      expect(hydrated.early.isConnected).toBe(false);
      // Only the rail's copy was settled; the top bar's copy is still pending and draws nothing.
      const left = hydrated.container.querySelectorAll<HTMLImageElement>('img.v3-photo');
      expect(left).toHaveLength(1);
      expect(left[0]).toHaveAttribute('data-state', 'pending');
      expect(hydrated.hydrationErrors).toEqual([]);
    } finally {
      hydrated.cleanup();
    }
  });

  it('shows a picture that loaded before React hydrated, without waiting for an event', async () => {
    const hydrated = await hydrateServerMarkup((early) => {
      Object.defineProperty(early, 'complete', { configurable: true, value: true });
      Object.defineProperty(early, 'naturalWidth', { configurable: true, value: 96 });
    });
    try {
      expect(hydrated.early.isConnected).toBe(true);
      expect(hydrated.early).toHaveAttribute('data-state', 'loaded');
      expect(hydrated.hydrationErrors).toEqual([]);
    } finally {
      hydrated.cleanup();
    }
  });

  it('restarts as pending when the person\'s photo address changes', () => {
    const { rerender } = render(shell());
    fireEvent.load(pictures()[0]);
    expect(pictures()[0]).toHaveAttribute('data-state', 'loaded');
    rerender(shell({ ...USER, photo: '/api/v3/me/photo?v=8' }));
    expect(pictures()[0]).toHaveAttribute('data-state', 'pending');
    expect(pictures()[0]).toHaveAttribute('src', '/api/v3/me/photo?v=8');
  });

  it('draws no picture and no image when the person has no photo address', () => {
    render(shell({ name: 'Bea Villanueva', initials: 'BV', campus: 'Manila' }));
    expect(document.querySelectorAll('img.v3-photo')).toHaveLength(0);
    for (const button of accountButtons()) {
      expect(within(button).getByText('BV')).toBeInTheDocument();
    }
  });

  it('leaves a presence avatar without a photo exactly as it was', () => {
    const { container } = render(<Avatar initials="MS" name="Mara Santos" />);
    expect(container.innerHTML).toBe(
      '<span class="v3-avatar" role="img" aria-label="Mara Santos" title="Mara Santos"><span aria-hidden="true">MS</span></span>',
    );
  });
});
