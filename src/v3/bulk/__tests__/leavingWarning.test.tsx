/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia, draftSend, notStored, pressSave } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

function fireBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}


beforeEach(() => {
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

const conflictAnswer = async (): Promise<SaveDraftResult> => ({
  status: 'review',
  items: [],
  conflicts: [
    {
      target: { kind: 'field', itemId: ACT.teamsPrep, field: 'DURATION' },
      itemId: ACT.teamsPrep,
      kind: 'value',
      field: 'DURATION',
      yours: '7',
      theirs: '9',
      by: { personId: 102, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:40:00.000Z' },
    },
  ],
  newIds: {},
  changes: [],
  history: { recorded: false, reason: 'unchanged' },
});

const change = () => fireEvent.change(screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' }), { target: { value: '7' } });

describe('leaving warning (issue 351 S2, A8; runsheet 542: while a change is not saved)', () => {
  it('does not warn when nothing is changed, and not once a change is saved', async () => {
    render(<Harness />);
    expect(fireBeforeUnload()).toBe(false);
    change();
    await pressSave();
    expect(fireBeforeUnload()).toBe(false);
  });

  it('warns while a change is not saved, and while its Save is on the way', async () => {
    const send = jest.fn(() => new Promise<SaveDraftResult>(() => undefined));
    render(<Harness send={send} />);
    change();
    expect(fireBeforeUnload()).toBe(true);
    await pressSave();
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns when Save could not store it', async () => {
    render(<Harness send={notStored()} />);
    change();
    await pressSave();
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns offline, where the change waits for the press', () => {
    render(<Harness offline />);
    change();
    expect(fireBeforeUnload()).toBe(true);
  });

  it('warns while someone else\'s value waits for a pick, and stops once it is saved', async () => {
    const send = draftSend();
    send.mockImplementationOnce(conflictAnswer);
    render(<Harness send={send} />);
    change();
    await pressSave();
    const review = screen.getByRole('dialog', { name: '1 change to review' });
    expect(fireBeforeUnload()).toBe(true);
    fireEvent.click(within(review).getAllByRole('radio')[0]);
    await act(async () => {
      fireEvent.click(within(review).getByRole('button', { name: 'Save 1 change' }));
    });
    await waitFor(() => expect(fireBeforeUnload()).toBe(false));
  });
});
