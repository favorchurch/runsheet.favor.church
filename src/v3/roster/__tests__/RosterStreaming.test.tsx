/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen, ROSTER_SUB, type RosterData } from '../RosterScreen';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A suspending tree must mount inside an awaited act, or React warns and never retries it. */
async function renderRoster(data: Promise<RosterData>) {
  await act(async () => {
    render(<RosterScreen today={FIXTURE_TODAY} data={data} respond={fixtureRespond} onReload={() => undefined} online />);
  });
}

describe('Roster while its read is in flight', () => {
  it('shows the page bar and one loading line for the roster before any data arrives', async () => {
    await renderRoster(deferred<RosterData>().promise);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Roster');
    expect(screen.getByText(ROSTER_SUB)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading your roster' })).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('replaces the loading line with the roster when it arrives', async () => {
    const read = deferred<RosterData>();
    await renderRoster(read.promise);
    await act(async () => read.resolve({ state: 'ready', assignments: volunteerAssignments() }));
    expect(screen.queryByRole('status', { name: 'Loading your roster' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('list').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Roster');
  });

  it('shows the failed read as the roster error, with the page bar kept', async () => {
    const read = deferred<RosterData>();
    await renderRoster(read.promise);
    await act(async () => read.resolve({ state: 'error' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Roster');
    expect(screen.queryByRole('status', { name: 'Loading your roster' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
