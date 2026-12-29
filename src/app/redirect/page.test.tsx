/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { config } from '@/middleware';
import OpenInBrowserPage from './page';

// Only the matcher of the middleware is read here.
jest.mock('next/server', () => ({}));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: unknown }) => children }));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

const show = async (to?: string) => render(await OpenInBrowserPage({ searchParams: Promise.resolve({ to }) }));

it('says how to open the page, links to it, and asks for no sign-in or service', async () => {
  await show('/services/42?tab=runsheet');
  expect(screen.getByRole('heading', { level: 1, name: 'Open this in your browser' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/services/42?tab=runsheet');
  expect(document.body).not.toHaveTextContent('42');
  expect(getServerSession).not.toHaveBeenCalled();
  expect(rockGet).not.toHaveBeenCalled();
});

it('shows only pictures the middleware leaves alone, so that none is redirected there', async () => {
  await show('/roster');
  const matcher = new RegExp(`^${config.matcher[0]}$`);
  const pictures = Array.from(document.querySelectorAll('img'), (img) => new URL(img.src, 'https://runsheet.example.test').pathname);
  expect(pictures.length).toBeGreaterThan(1);
  expect(pictures.filter((path) => matcher.test(path))).toEqual([]);
});

it.each([undefined, '', 'https://outside.example', '//outside.example', '/\\outside.example', '%2F%2Foutside.example', 'javascript:alert(1)'])('links Home for %j', async (to) => {
  await show(to);
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/');
});
