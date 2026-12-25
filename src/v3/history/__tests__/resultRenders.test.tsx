/**
 * @jest-environment jsdom
 */
/** The D10-partly and D10-stopped renders reach their result on their own and say so on the page. */
import '@testing-library/jest-dom';
import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import { D10PartlyRestored, D10StoppedRestore } from '../fixtures/screens';
import { historyFixtures } from '../fixtures';

jest.mock('@/v3/shell/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('@/v3/workspace/ServiceWorkspace', () => ({ ServiceWorkspace: () => null }));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));

configure({ asyncUtilTimeout: 5000 });

const ready = () => document.documentElement.hasAttribute('data-history-ready');
const listed = (title: string) =>
  within(within(screen.getByRole('status', { name: 'Restore result' })).getByRole('list', { name: title }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
const pushState = window.history.pushState.bind(window.history);

/** What Next's app router does, which jsdom lacks: marks the entry, and keeps the mark on a pushed one. */
function route() {
  window.history.replaceState({ __NA: true }, '');
  window.history.pushState = (data, unused, url) => pushState({ ...data, __NA: true }, unused, url);
}

beforeEach(() => window.history.replaceState(null, ''));
afterEach(async () => {
  cleanup();
  // The closed sheet steps back over its history entry a moment later.
  await pause();
  window.history.pushState = pushState;
});

describe('the restore result renders', () => {
  it('are served as D10-partly and D10-stopped', () => {
    expect(Object.keys(historyFixtures)).toEqual(expect.arrayContaining(['D10-partly', 'D10-stopped']));
  });

  it.each([
    ['D10-partly', D10PartlyRestored],
    ['D10-stopped', D10StoppedRestore],
  ])('%s keeps the sheet shut until the router has marked history, so the page never reloads itself', async (_id, Render) => {
    render(<Render />);
    await pause();
    expect(screen.queryByRole('dialog', { name: 'Version history' })).not.toBeInTheDocument();
    expect(window.history.state).toBeNull();
    expect(ready()).toBe(false);

    route();
    await waitFor(() => expect(ready()).toBe(true));
    // The sheet's own entry is one the router can go back onto.
    expect(window.history.state).toMatchObject({ __runsheetOverlay: expect.any(String), __NA: true });
  });

  it('D10-partly: one refused, one changed by someone else and two activities back', async () => {
    route();
    render(<D10PartlyRestored />);
    await waitFor(() => expect(ready()).toBe(true));
    expect(screen.getByText('1 of 3 fields were restored.')).toBeInTheDocument();
    expect(listed('Not restored')).toHaveLength(1);
    expect(listed('Changed again while restoring and left as it is')).toHaveLength(1);
    expect(listed('Came back')).toHaveLength(2);
  });

  it('D10-stopped: a restore that stopped early', async () => {
    route();
    render(<D10StoppedRestore />);
    await waitFor(() => expect(ready()).toBe(true));
    expect(screen.getByText(/^Restore stopped: Rock did not answer\./)).toBeInTheDocument();
    expect(listed('No answer, so it may have been saved')).toHaveLength(1);
    expect(listed('Not tried')).toHaveLength(1);
    expect(listed('Deleted activities not tried')).toHaveLength(2);
  });
});
