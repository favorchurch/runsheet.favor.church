/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { ArrivalShell } from '../ArrivalShell';

const mockPathname = jest.fn(() => '/');
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname() }));

const PAGES = ['/', '/services', '/roster', '/runsheet', '/services/42'];
/** Every word the page part may hold: the app's own titles and states. Nothing from a person or a service. */
const OWN_WORDS = ['Home', 'Services', 'Roster', 'Your Rock roster assignments', 'Signing in', 'Loading', 'Loading home', 'services', 'roster', 'Loading the runsheet'];

function texts(root: Element): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (walker.nextNode()) found.push((walker.currentNode.textContent ?? '').trim());
  return found.filter(Boolean);
}

describe('the shell before anybody is confirmed', () => {
  it.each(PAGES)('%s carries no person, count, live tab or account control', (page) => {
    const { container } = render(<ArrivalShell path={page} />);
    expect(container.querySelectorAll('.v3-me-n, .v3-count, .v3-tab-live, .v3-photo, .v3-connect-ai, [role="dialog"]')).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/Account|@|campus|Manila|Brisbane|Seoul/);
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

  it('has working tabs, with the asked page current', () => {
    render(<ArrivalShell path="/services/42" />);
    expect(screen.getAllByRole('link', { name: 'Home' }).map((link) => link.getAttribute('href'))).toEqual(['/', '/']);
    for (const link of screen.getAllByRole('link', { name: 'Services' })) expect(link).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/', '.v3-hd-grid'],
    ['/services', '.v3-pg-sk'],
    ['/roster/', '.v3-pg-sk'],
    ['/runsheet', '.v3-ws-tab'],
    ['/services/42?view=Band', '.v3-ws-sk-list'],
    ['/42', '.v3-ws-sk-list'],
    ['/create', '.v3-pg-sk'],
  ])('shows the skeleton of %s', (page, shape) => {
    const { container } = render(<ArrivalShell path={page} />);
    expect(container.querySelector(shape)).toBeInTheDocument();
  });

  it("follows the browser's address when it is not told a page", () => {
    mockPathname.mockReturnValue('/roster');
    render(<ArrivalShell />);
    expect(screen.getByRole('heading', { level: 1, name: 'Roster' })).toBeInTheDocument();
    mockPathname.mockReturnValue('/');
  });

  it('draws placeholders that neither move nor change colour', () => {
    const read = (name: string) => fs.readFileSync(path.join(__dirname, name), 'utf8');
    expect(read('../skeleton.css')).not.toMatch(/animation:|transition:|@keyframes/);
    const blocks = [...read('../../../workspace/workspace.css').matchAll(/\.v3-ws-sk[^{}]*\{([^}]*)\}/g)];
    expect(blocks.length).toBeGreaterThan(5);
    for (const [, body] of blocks) expect(body).not.toMatch(/animation|transition/);
  });
});
