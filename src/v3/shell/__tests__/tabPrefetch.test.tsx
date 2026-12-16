/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { usePathname } from 'next/navigation';
import { AppShell } from '../AppShell';

jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => (
    <a {...props} data-prefetch={String(prefetch)} />
  ),
}));

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };

function prefetchOn(path: string) {
  jest.mocked(usePathname).mockReturnValue(path);
  const { unmount } = render(<AppShell user={USER}>page</AppShell>);
  const found = screen
    .getAllByRole('link')
    .filter((link) => link.className === 'v3-tab')
    .map((link) => [link.getAttribute('href'), link.getAttribute('data-prefetch')]);
  unmount();
  return new Map(found as Array<[string, string]>);
}

describe('tab prefetch', () => {
  it.each(['/', '/roster', '/services'])('from %s only the Runsheet tab is loaded in full ahead of the tap', (path) => {
    expect([...prefetchOn(path)]).toEqual([
      ['/', 'undefined'],
      ['/roster', 'undefined'],
      ['/services', 'undefined'],
      ['/runsheet', 'true'],
    ]);
  });

  it.each(['/runsheet', '/services/123'])('from %s, where each save re-prefetches visible links, it is not', (path) => {
    expect(prefetchOn(path).get('/runsheet')).toBe('undefined');
  });
});
