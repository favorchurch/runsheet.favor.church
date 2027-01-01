/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import { getTabbable } from '@/v3/ui';
import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
import { RAIL_COOKIE } from '../railPreference';
import { resetReadAccessForTests } from '../readAccess';
import { useShellDestination } from '../ShellContext';

// jsdom has no constructable stylesheets, so the elements themselves are left out: these tests are about where they go.
const connectAiLoads: { legacy: () => void; own: () => void } = {
  legacy: () => undefined,
  own: () => undefined,
};
jest.mock('@/connect-ai/connect-ai.js', () => {
  connectAiLoads.legacy();
  return {};
});
jest.mock('@/connect-ai/own/connect-ai.js', () => {
  connectAiLoads.own();
  return {};
});
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));
const mockPathname = jest.mocked(usePathname);

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };

function renderShell(props: Partial<Parameters<typeof AppShell>[0]> = {}) {
  return render(
    <AppShell user={USER} {...props}>
      <PageHeader title="Home" sub="Sunday 13 December · Manila" />
      <p>Page body</p>
    </AppShell>,
  );
}

function clearRailCookie() {
  document.cookie = `${RAIL_COOKIE}=; path=/; max-age=0`;
}

beforeEach(() => {
  resetReadAccessForTests();
  mockPathname.mockReturnValue('/');
  clearRailCookie();
});

describe('Connect AI in the shell', () => {
  const controls = () => [...document.querySelectorAll('favor-connect-ai')];

  it('is offered only when the app says so', () => {
    renderShell();
    expect(controls()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]);
    expect(screen.getByRole('dialog', { name: 'Account' }).querySelector('favor-connect-ai')).toBeNull();
  });

  it('sits in the rail beside the destinations, never inside a navigation, and shrinks with it', () => {
    renderShell({ connectAi: true });
    const [rail] = controls();
    expect(controls()).toHaveLength(1);
    expect(rail.closest('aside')).toHaveAccessibleName('Sidebar');
    expect(rail.closest('nav')).toBeNull();
    expect(rail).toHaveAttribute('variant', 'nav');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(rail).toHaveAttribute('variant', 'icon');
  });

  it('is on the account sheet too, for phones, where there is no rail', () => {
    renderShell({ connectAi: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]);
    expect(screen.getByRole('dialog', { name: 'Account' }).querySelector('favor-connect-ai')).toHaveAttribute('surface', 'sheet');
  });

  async function renderIsolated(
    props: { connectAi?: boolean; ownButton?: boolean },
    expectLoaded: 'own' | 'legacy',
    rerenderProps?: { connectAi?: boolean; ownButton?: boolean },
  ) {
    const legacyLoaded = jest.fn();
    const ownLoaded = jest.fn();
    connectAiLoads.legacy = legacyLoaded;
    connectAiLoads.own = ownLoaded;

    try {
      jest.resetModules();
      await jest.isolateModulesAsync(async () => {
        jest.doMock('react', () => React);
        jest.doMock('react/jsx-runtime', () => ReactJsxRuntime);
        const { AppShell: IsolatedAppShell } = await import('../AppShell');
        // A page load of its own, on a device nobody has used.
        window.localStorage.clear();
        const view = render(
          <IsolatedAppShell user={USER} {...props}>
            <p>Page body</p>
          </IsolatedAppShell>,
        );
        const expected = expectLoaded === 'own' ? ownLoaded : legacyLoaded;
        await waitFor(() => expect(expected).toHaveBeenCalledTimes(1));
        expect(view.container.querySelectorAll('favor-connect-ai')).toHaveLength(1);
        fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]);
        expect(screen.getByRole('dialog', { name: 'Account' }).querySelector('favor-connect-ai')).toHaveAttribute('surface', 'sheet');
        if (rerenderProps) {
          view.rerender(
            <IsolatedAppShell user={USER} {...rerenderProps}>
              <p>Page body</p>
            </IsolatedAppShell>,
          );
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
          });
          expect(screen.getByRole('dialog', { name: 'Account' }).querySelector('favor-connect-ai')).toHaveAttribute('surface', 'sheet');
        }
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        view.unmount();
      });
    } finally {
      connectAiLoads.legacy = () => undefined;
      connectAiLoads.own = () => undefined;
    }

    return { legacyLoaded, ownLoaded };
  }

  it('shows only one button per page: ownButton picks 1.3.0 and never imports 1.1.0', async () => {
    const { legacyLoaded, ownLoaded } = await renderIsolated({ connectAi: true, ownButton: true }, 'own', { connectAi: true, ownButton: false });
    expect(ownLoaded).toHaveBeenCalledTimes(1);
    expect(legacyLoaded).not.toHaveBeenCalled();
  });

  it('with connectAi and no ownButton, imports 1.1.0 and never imports 1.3.0', async () => {
    const { legacyLoaded, ownLoaded } = await renderIsolated({ connectAi: true }, 'legacy', { connectAi: true, ownButton: true });
    expect(legacyLoaded).toHaveBeenCalledTimes(1);
    expect(ownLoaded).not.toHaveBeenCalled();
  });

  it('renders ownButton alone, imports only 1.3.0, and shrinks it with the rail', async () => {
    const { legacyLoaded, ownLoaded } = await renderIsolated({ ownButton: true }, 'own');
    expect(ownLoaded).toHaveBeenCalledTimes(1);
    expect(legacyLoaded).not.toHaveBeenCalled();

    renderShell({ ownButton: true });
    const [rail] = controls();
    expect(controls()).toHaveLength(1);
    expect(rail).toHaveAttribute('variant', 'nav');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(rail).toHaveAttribute('variant', 'icon');
  });
});

describe('AppShell navigation', () => {
  it('renders the four destinations in both bars, and the rail always adds Runsheet (#280)', () => {
    renderShell();
    const navs = screen.getAllByRole('navigation', { name: 'Main' });
    expect(navs).toHaveLength(2);
    const links = navs.map((nav) => within(nav).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]));
    const destinations = [
      ['Home', '/'],
      ['Roster', '/roster'],
      ['Services', '/services'],
      ['Songs', '/songs'],
    ];
    // Rail (desktop): with no selected service the fifth link opens the Runsheet tab.
    expect(links[0]).toEqual([...destinations, ['Runsheet', '/runsheet']]);
    // Tab bar (mobile): four tabs until a service is selected (#243).
    expect(links[1]).toEqual(destinations);
  });

  it('keeps Services current for a template, which is not a service, until the template closes', () => {
    mockPathname.mockReturnValue('/services/900');
    function Template({ id }: { id: 'services' | undefined }) {
      useShellDestination(id);
      return <p>Template</p>;
    }
    const current = () =>
      screen.getAllByRole('navigation', { name: 'Main' }).map((nav) =>
        within(nav)
          .getAllByRole('link')
          .filter((link) => link.getAttribute('aria-current') === 'page')
          .map((link) => link.textContent),
      );
    const { rerender } = render(
      <AppShell user={USER}>
        <Template id="services" />
      </AppShell>,
    );
    expect(current()).toEqual([['Services'], ['Services']]);
    rerender(
      <AppShell user={USER}>
        <Template id={undefined} />
      </AppShell>,
    );
    expect(current()).toEqual([['Services'], ['Services']]);
  });

  it.each([
    ['/', 'Home', 'Home'],
    ['/roster', 'Roster', 'Roster'],
    ['/services/42', 'Services', 'Services'],
    ['/services', 'Services', 'Services'],
    // The Runsheet tab's path: the rail's Runsheet link is current; the tab bar has none, so Services.
    ['/runsheet', 'Runsheet', 'Services'],
  ])('marks only the destination for %p as the current page', (path, rail, bar) => {
    mockPathname.mockReturnValue(path);
    renderShell();
    const current = screen.getAllByRole('navigation', { name: 'Main' }).map((nav) =>
      within(nav)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('aria-current') === 'page')
        .map((link) => link.textContent),
    );
    expect(current).toEqual([[rail], [bar]]);
  });

  it('marks nothing current on a path outside the three destinations', () => {
    mockPathname.mockReturnValue('/create');
    renderShell();
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
  });

  it('lets a fixture override the current destination', () => {
    mockPathname.mockReturnValue('/dev/v3/M01');
    renderShell({ current: 'roster' });
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(Array.from(current, (el) => el.textContent?.replace(/\d+$/, ''))).toEqual(['Roster', 'Roster']);
  });

  it('shows the Roster count with a spoken label, and no badge when nothing needs a response', () => {
    const { unmount } = renderShell({ rosterCount: 3 });
    const badges = screen.getAllByLabelText('3 need a response');
    expect(badges).toHaveLength(2);
    badges.forEach((badge) => expect(badge.closest('a')).toHaveAttribute('href', '/roster'));
    unmount();

    renderShell({ rosterCount: 1 });
    expect(screen.getAllByLabelText('1 needs a response')).toHaveLength(2);
  });

  it('renders no badge for a zero count', () => {
    renderShell({ rosterCount: 0 });
    expect(document.querySelector('.v3-count')).toBeNull();
  });
});

describe('AppShell landmarks and focus order', () => {
  it('makes the skip link the first Tab stop, pointing at the one main landmark', () => {
    const { container } = renderShell();
    const first = getTabbable(container)[0];
    expect(first).toHaveTextContent('Skip to content');
    expect(first).toHaveAttribute('href', '#main');
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('complementary', { name: 'Sidebar' })).toBeInTheDocument();
  });

  it('has exactly one h1, from the page header inside main', () => {
    renderShell();
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Home');
    expect(screen.getByRole('main')).toContainElement(h1s[0]);
  });
});

describe('AppShell rail collapse (SPEC section 5)', () => {
  it('collapses and expands with the right name, state and class, keeping focus on the button', () => {
    const { container } = renderShell();
    const shell = container.querySelector('.v3-shell')!;
    const button = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(shell).not.toHaveClass('v3-rail-min');

    button.focus();
    fireEvent.click(button);
    expect(button).toHaveAccessibleName('Expand sidebar');
    expect(button).toHaveAttribute('title', 'Expand sidebar');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(shell).toHaveClass('v3-rail-min');
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    expect(button).toHaveAccessibleName('Collapse sidebar');
    expect(shell).not.toHaveClass('v3-rail-min');
    expect(document.activeElement).toBe(button);
  });

  it('saves the collapsed state for this device and clears it on expand', () => {
    renderShell();
    const button = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(button);
    expect(document.cookie).toContain(`${RAIL_COOKIE}=collapsed`);
    fireEvent.click(button);
    expect(document.cookie).not.toContain(`${RAIL_COOKIE}=collapsed`);
  });

  it('starts collapsed when the server read the saved state', () => {
    const { container } = renderShell({ initialCollapsed: true });
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps destination labels for screen readers and as tooltips when collapsed', () => {
    renderShell({ initialCollapsed: true });
    const rail = screen.getByRole('complementary', { name: 'Sidebar' });
    for (const label of ['Home', 'Roster', 'Services']) {
      const link = within(rail).getByRole('link', { name: label });
      expect(link).toHaveAttribute('title', label);
    }
  });
});

describe('product name (SPEC section 13)', () => {
  it('names the product Runsheet Studio on the rail, with Studio on its own line under Runsheet', () => {
    const { container } = renderShell();
    const word = container.querySelector('.v3-rail .v3-brand-word');
    expect(word).toHaveTextContent(/^Runsheet Studio$/);
    expect(word?.querySelector('.v3-brand-sub')).toHaveTextContent(/^Studio$/);
  });
});

describe('Account', () => {
  it('opens from the rail and from the header avatar, and offers Sign out', () => {
    renderShell();
    const [railButton, headerButton] = screen.getAllByRole('button', { name: 'Account: Bea Villanueva' });
    act(() => railButton.click());
    let dialog = screen.getByRole('dialog', { name: 'Account' });
    expect(within(dialog).getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/api/auth/logout');
    expect(within(dialog).getByText('bea@example.test')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => headerButton.click());
    dialog = screen.getByRole('dialog', { name: 'Account' });
    expect(dialog).toBeInTheDocument();
  });
});

describe('PageHeader outside the shell', () => {
  it('renders the title and sub line without an account avatar', () => {
    render(<PageHeader title="Services" sub="Manila" actions={<button type="button">New service</button>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeInTheDocument();
    expect(screen.getByText('Manila')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New service' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Account/ })).toBeNull();
  });

  it('puts the sub line directly in the bar, and none without a sub: shell.css picks the bar height from it', () => {
    const { container, rerender } = render(<PageHeader title="Services" sub="Manila" />);
    expect(container.querySelector('.v3-top > .v3-top-sub')).toHaveTextContent('Manila');
    rerender(<PageHeader title="Home" />);
    expect(container.querySelector('.v3-top')).not.toBeNull();
    expect(container.querySelector('.v3-top-sub')).toBeNull();
  });
});
