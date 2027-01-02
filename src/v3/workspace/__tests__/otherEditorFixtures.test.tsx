/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { cleanup, configure, render, waitFor } from '@testing-library/react';
import { CardsSceneScreen, type CardsScene } from '../fixtures/saveCancel/screens';

/* Runsheet 542: the gallery screens of the editor over Compare, on the real host. */

configure({ asyncUtilTimeout: 10_000 });
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/dev/v3',
}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
// Jest cannot parse the stylesheets the screens import.
jest.mock('@/v3/editor/editor.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));
jest.mock('@/v3/draft/ui/draft.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/songs/key/key.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));

beforeEach(() => {
  window.history.replaceState(null, '', '/dev/v3/S759');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(cleanup);

const heading = () => document.querySelector('.v3-ed h2')?.textContent;

it.each<[CardsScene, string]>([
  ['compare-other', 'Edit activity · 11AM'],
  ['compare-own', 'Edit activity · 9AM'],
])('%s opens its editor once the router has marked the entry, naming its service', async (scene, name) => {
  render(<CardsSceneScreen scene={scene} />);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(heading()).toBeUndefined();
  window.history.replaceState({ __NA: true }, '');
  await waitFor(() => expect(heading()).toBe(name));
  expect(document.querySelector('.v3-ws-cmp-ed')).toHaveAttribute('aria-label', 'Edit activity');
});
