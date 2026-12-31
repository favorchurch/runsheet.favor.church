/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { AppShell } from '@/v3/shell/AppShell';
import { WorkspaceSkeleton } from '@/v3/workspace/states';
import { ArrivalShell } from '../ArrivalShell';
import { isV3Page } from '../page';

const mockPathname = jest.fn(() => '/');
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname() }));

// Marks what the shell mounts: a closed account sheet draws nothing, and a link's prefetch is not in the HTML.
jest.mock('@/v3/shell/AccountDialog', () => ({ AccountDialog: () => <i data-testid="account" /> }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch, children, ...rest }: { prefetch?: boolean; children: React.ReactNode }) => <a data-prefetch={String(prefetch)} {...rest}>{children}</a>,
}));

const PAGES = ['/', '/services', '/songs', '/roster', '/runsheet', '/services/42'];
/** Every word the page part may hold: the app's own titles and states. Nothing from a person or a service. */
const OWN_WORDS = ['Home', 'Runsheet', 'Services', 'Roster', 'Your Rock roster assignments', 'Signing in', 'Loading', 'Loading home', 'services', 'roster', 'Loading the runsheet', 'Songs', 'One library for every campus', 'songs'];

function texts(root: Element): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (walker.nextNode()) found.push((walker.currentNode.textContent ?? '').trim());
  return found.filter(Boolean);
}

describe('the shell before anybody is confirmed', () => {
  it('counts Songs among the app’s pages, with its filters', () => {
    expect(['/songs', '/songs?key=G', '/songs/', '/songsx'].map(isV3Page)).toEqual([true, true, true, false]);
  });

  it.each(PAGES)('%s carries no person, count, live tab or account control', (page) => {
    const { container } = render(<ArrivalShell path={page} />);
    expect(container.querySelectorAll('.v3-me-n, .v3-count, .v3-tab-live, .v3-photo, .v3-connect-ai, [role="dialog"]')).toHaveLength(0);
    // Songs' own line names no campus, only that there is one library for all of them.
    expect(container.innerHTML.replace('One library for every campus', '')).not.toMatch(/Account|@|campus|Manila|Brisbane|Seoul/);
    for (const text of texts(screen.getByRole('main'))) expect(OWN_WORDS).toContain(text);
  });

  it.each(PAGES)('%s says "Signing in" as a status in the header and in the rail', (page) => {
    const { container } = render(<ArrivalShell path={page} />);
    for (const place of ['.v3-main header', '.v3-rail']) {
      const status = container.querySelector(`${place} [role="status"]`);
      expect(status).toHaveTextContent('Signing in');
      expect(status?.querySelectorAll('.v3-spin')).toHaveLength(1);
    }
  });

  it('keeps the rail collapsed, with the words there for screen readers', () => {
    const { container } = render(<ArrivalShell path="/" initialCollapsed />);
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    expect(container.querySelector('.v3-rail [role="status"] .v3-lbl')).toHaveTextContent('Signing in');
  });

  it('mounts no account sheet and loads no tab ahead, unlike for a signed-in person', () => {
    const tabs = () => screen.getAllByRole('link', { name: /^(Home|Roster|Services)$/ }).map((link) => link.getAttribute('data-prefetch'));
    const { unmount } = render(<ArrivalShell path="/" />);
    expect(screen.queryByTestId('account')).toBeNull();
    expect(new Set(tabs())).toEqual(new Set(['false']));
    unmount();
    render(<AppShell user={{ name: 'Mara Santos', initials: 'MS', campus: '' }}>page</AppShell>);
    expect(screen.getByTestId('account')).toBeInTheDocument();
    expect(new Set(tabs())).toEqual(new Set(['undefined']));
  });

  it('has working tabs, with the asked page current', () => {
    render(<ArrivalShell path="/services/42" />);
    expect(screen.getAllByRole('link', { name: 'Home' }).map((link) => link.getAttribute('href'))).toEqual(['/', '/']);
    for (const link of screen.getAllByRole('link', { name: 'Services' })) expect(link).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/', '.v3-hd-grid', 'Runsheet Home'],
    ['/services', '.v3-pg-sk', 'Services'],
    ['/songs?key=G', '.v3-pg-sk', 'Songs'],
    ['/roster/', '.v3-pg-sk', 'Roster'],
    ['/runsheet', '.v3-ws-tab', 'Loading the runsheet'],
    ['/services/42?view=Band', '.v3-ws-sk-list', 'Loading the runsheet'],
    ['/42', '.v3-ws-sk-list', 'Loading the runsheet'],
    ['/create', '.v3-pg-sk', 'Runsheet Studio'],
  ])('shows the skeleton of %s', (page, shape, title) => {
    const { container } = render(<ArrivalShell path={page} />);
    expect(container.querySelector(shape)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
  });

  it("follows the browser's address when it is not told a page", () => {
    mockPathname.mockReturnValue('/roster');
    render(<ArrivalShell />);
    expect(screen.getByRole('heading', { level: 1, name: 'Roster' })).toBeInTheDocument();
    mockPathname.mockReturnValue('/');
  });

  it.each(['/runsheet', '/services/42'])('%s has grey shapes where the layout icons and the lines above the rows will be', (page) => {
    const { container } = render(<ArrivalShell path={page} />);
    const bar = container.querySelector('.v3-ws-sk-bar')!;
    expect(bar.querySelectorAll('.v3-ws-sk-ic')).toHaveLength(2);
    expect(bar.querySelector('svg')).toBeNull();
    // Key roles, the prep start and the column names, in that order, so the rows start where they will.
    const above = Array.from(container.querySelector('.v3-ws-tl')!.children).map((el) => el.className);
    expect(above).toEqual(['v3-ws-inline v3-ws-sk-disc', 'v3-ws-cols', 'v3-ws-sk-list']);
  });

  // As high as the saved and the fresh runsheet's header, or the rows move when they take its place.
  it('has the second header bar under 900, as a shape, in the header row in phone landscape', () => {
    const { container } = render(<ArrivalShell path="/runsheet" />);
    expect(container.querySelector('.v3-ws-sk-bar > .v3-ws-sk-tools')).toBeInTheDocument();
    expect(container.querySelector('.v3-ws-sk-ttl')).toBeInTheDocument();
    const css = fs.readFileSync(path.join(__dirname, '../../../workspace/workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*display:\s*none[^{}]*\}/g)].flatMap((rule) => rule[1].split(',').map((selector) => selector.trim()));
    expect(hidden.filter((selector) => /\.v3-ws-sk-bar$/.test(selector))).toEqual([]);
    expect(css).toMatch(/max-height: 560px\) \{[^@]*\.v3-ws-sk-bar \{[^}]*order: 0;/);
    expect(css).toMatch(/max-width: 899px\) \{[^@]*\.v3-ws-sk-ttl \{[^}]*min-height: var\(--touch\);/);
    expect(css).toMatch(/max-width: 899px\) \{[^@]*\.v3-ws-sk-bar > \.v3-wsbar-gap,\s*\.v3 \.v3-ws-sk-bar > \.v3-wsbar-lay \{\s*display: none;/);
    expect(css).toMatch(/min-width: 900px\) \{\s*\.v3 \.v3-ws-sk-tools \{\s*display: none;/);
  });

  it('keeps the layout icons for someone let in, while their runsheet loads', () => {
    const { container } = render(
      <AppShell user={{ name: 'Mara Santos', initials: 'MS', campus: '' }}>
        <WorkspaceSkeleton />
      </AppShell>,
    );
    const bar = container.querySelector('.v3-ws-sk-bar')!;
    expect(bar.querySelectorAll('svg')).toHaveLength(2);
    expect(bar.querySelector('.v3-ws-sk-ic')).toBeNull();
  });

  it('draws placeholders that neither move nor change colour', () => {
    const read = (name: string) => fs.readFileSync(path.join(__dirname, name), 'utf8');
    expect(read('../skeleton.css')).not.toMatch(/animation:|transition:|@keyframes/);
    const blocks = [...read('../../../workspace/workspace.css').matchAll(/\.v3-ws-sk[^{}]*\{([^}]*)\}/g)];
    expect(blocks.length).toBeGreaterThan(5);
    for (const [, body] of blocks) expect(body).not.toMatch(/animation|transition/);
  });
});
