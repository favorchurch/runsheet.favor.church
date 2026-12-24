/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, render, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { ApplyScreen } from '../fixtures/screens';

/* Issue 308: the review fixture that opens with the activity editor. */

configure({ asyncUtilTimeout: 30_000 });
jest.setTimeout(120_000);

jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/editor/editor.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/apply/apply.css', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/dev/v3/A308-editor',
  useSearchParams: () => new URLSearchParams(),
}));

/** As the app router does: history entries are marked from an effect above the screen, after its first one. */
function Router({ children }: { children: ReactNode }) {
  useEffect(() => {
    const push = window.history.pushState.bind(window.history);
    window.history.pushState = (data, unused, url) => push({ ...data, __NA: true }, unused, url);
    return () => {
      window.history.pushState = push;
    };
  }, []);
  return children;
}

it('opens the editor on Sermon with a history entry the router has marked', async () => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  render(
    <Router>
      <ApplyScreen scene="timeline" mark="editor" editor />
    </Router>,
  );
  await waitFor(() => expect(document.documentElement).toHaveAttribute('data-apply-scene', 'editor'));
  expect(screen.getByLabelText('Title')).toHaveValue('Sermon');
  // Unmarked, going back to this entry would reload the page.
  expect(window.history.state).toMatchObject({ __runsheetOverlay: expect.any(String), __NA: true });
});
