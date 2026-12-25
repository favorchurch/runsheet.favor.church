/**
 * @jest-environment jsdom
 */
/** The five restore result renders reach their result on their own and say so on the page. */
import '@testing-library/jest-dom';
import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import { D10AllRestored, D10FieldsRestored, D10LongRestore, D10PartlyRestored, D10StoppedRestore } from '../fixtures/screens';
import { historyFixtures } from '../fixtures';

jest.mock('@/v3/shell/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('@/v3/workspace/ServiceWorkspace', () => ({ ServiceWorkspace: () => null }));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));

configure({ asyncUtilTimeout: 5000 });

const ready = () => document.documentElement.hasAttribute('data-history-ready');
const said = () => screen.getByRole('status', { name: 'Restore result' }).textContent;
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
  it('are each served under their own id', () => {
    expect(Object.keys(historyFixtures)).toEqual(expect.arrayContaining(['D10-partly', 'D10-stopped', 'D10-restored', 'D10-fields', 'D10-long']));
  });

  it.each([
    ['D10-partly', D10PartlyRestored],
    ['D10-stopped', D10StoppedRestore],
    ['D10-restored', D10AllRestored],
    ['D10-fields', D10FieldsRestored],
    ['D10-long', D10LongRestore],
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

  it('D10-restored: every field restored and the deleted activities named', async () => {
    route();
    render(<D10AllRestored />);
    await waitFor(() => expect(ready()).toBe(true));
    expect(said()).toBe(
      'Restored the version from Fri 11 Dec 5:00 PM. 2 deleted activities came back: “Offering”, ' +
        '“Ministry spotlight: the Hospitality team welcomes first-time guests and shares how to join the Sunday crew”. ' +
        'It is saved as a new version on top.',
    );
  });

  it('D10-fields: every field restored and nothing to bring back', async () => {
    route();
    render(<D10FieldsRestored />);
    await waitFor(() => expect(ready()).toBe(true));
    expect(said()).toBe('Restored the version from Thu 10 Dec 6:40 PM. It is saved as a new version on top.');
  });

  it('D10-long: seven refused fields on long titles show five, then how many more', async () => {
    route();
    render(<D10LongRestore />);
    await waitFor(() => expect(ready()).toBe(true));
    expect(screen.getByText('0 of 7 fields were restored.')).toBeInTheDocument();
    const fast = 'Fast Songs with the full band, two worship leaders, the youth choir and a countdown straight out of the pre-roll';
    const slow = 'Slow Songs leading into a time of prayer for families, students and everyone visiting for the first time today';
    const mc2 = 'MC2 with the giving moment, the new people welcome and every next step announcement for the coming month';
    const refused = (field: string, title: string) => `${field} on “${title}”: the old value cannot be saved`;
    expect(within(screen.getByRole('status', { name: 'Restore result' })).getAllByRole('list')).toHaveLength(1);
    expect(listed('Not restored')).toEqual([
      refused('Lighting', fast),
      refused('Audio', fast),
      refused('Main instrument', slow),
      refused('LED / Live screens', slow),
      refused('Detail', mc2),
      'and 2 more',
    ]);
  });
});
