/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia, failed, never, ok } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));

const conflict = async (r: { itemId: number; field: string }): Promise<SaveFieldResult> => ({
  status: 'conflict',
  itemId: r.itemId,
  field: r.field,
  theirs: '<p>Edited by Paolo</p>',
  by: { personId: 102, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:40:00.000Z' },
});

function fireBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const syncChip = () => document.querySelector<HTMLElement>('.v3-sync')!;

beforeEach(() => {
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('leaving warning (issue 351 S2, A8)', () => {
  it('does not warn when every cell is saved', async () => {
    render(
      <Harness
        save={ok}
        initial={{
          layout: 'bulk',
          edits: [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>Confirmed update</p>' }],
        }}
      />,
    );
    await waitFor(() => expect(syncChip()).toHaveTextContent(/Saved/));
    expect(fireBeforeUnload()).toBe(false);
  });

  it('warns while a cell is still saving', async () => {
    render(
      <Harness
        save={never}
        initial={{
          layout: 'bulk',
          edits: [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>In flight</p>' }],
        }}
      />,
    );
    await waitFor(() => expect(syncChip()).toHaveTextContent(/Saving/));
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns when a cell save has failed', async () => {
    render(
      <Harness
        save={failed}
        initial={{
          layout: 'bulk',
          edits: [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>Failed write</p>' }],
        }}
      />,
    );
    await waitFor(() => expect(syncChip()).toHaveTextContent(/Not saved/i));
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns when edits are waiting to send offline', async () => {
    render(
      <Harness
        save={ok}
        offline
        initial={{
          layout: 'bulk',
          edits: [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>Waiting offline</p>' }],
        }}
      />,
    );
    await waitFor(() => expect(syncChip()).toHaveTextContent(/Offline/i));
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns when a save is in conflict', async () => {
    render(
      <Harness
        save={conflict}
        initial={{
          layout: 'bulk',
          edits: [{ itemId: ACT.teamsPrep, field: 'DESCRIPTION', value: '<p>Conflicting edit</p>' }],
        }}
      />,
    );
    await waitFor(() => expect(syncChip()).toHaveTextContent(/to review/i));
    expect(fireBeforeUnload()).toBe(true);
    // Resolving the conflict clears the warning once saved.
    const cell = screen.getByRole('textbox', { name: 'Detail, All Teams Prep, Doors Open' }).closest('td')!;
    fireEvent.doubleClick(cell);
    const useTheirs = await screen.findByRole('button', { name: /Use Paolo/ });
    act(() => {
      fireEvent.click(useTheirs);
    });
    await waitFor(() => expect(fireBeforeUnload()).toBe(false));
  });
});
