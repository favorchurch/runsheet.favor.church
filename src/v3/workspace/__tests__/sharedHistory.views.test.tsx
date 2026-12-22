/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { setupHistoryTests, row, field, openEditor, barButton, press, timeline, toBulk, toTimeline, gridBox, setCell, retype } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: one history across the Timeline and Bulk edit. */

jest.mock('@/v3/editor/styles', () => ({}));
setupHistoryTests();

describe('one history across Timeline and Bulk edit', () => {
  it('walks changes from both views back in the order they were made, from either view', async () => {
    const { sent } = timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent()).toEqual(['Message']));
    toBulk();
    const minutes = (gridBox('Duration, MC1') as HTMLInputElement).value;
    await setCell('Duration, MC1', '9');
    await waitFor(() => expect(sent()).toEqual(['Message', '9']));

    // The Bulk edit change is taken back from the Timeline, though the grid is not on screen.
    toTimeline();
    await press('Undo');
    await waitFor(() => expect(sent()).toEqual(['Message', '9', minutes]));
    // And the Timeline change from Bulk edit.
    toBulk();
    await press('Undo');
    await waitFor(() => expect(sent()).toEqual(['Message', '9', minutes, 'Sermon']));
    toTimeline();
    expect(row('Sermon')).toBeInTheDocument();
    await press('Redo');
    expect(row('Message')).toBeInTheDocument();
  });

  it('keeps the newest 50 steps, counted across both views', async () => {
    const { sent } = timeline();
    openEditor('Sermon');
    // Found once: looking each one up by role for every step costs more than the steps do.
    const title = field('Title');
    const duration = field('Duration');
    for (let i = 0; i <= 50; i += 1) {
      act(() => title.focus());
      fireEvent.change(title, { target: { value: `S${i}` } });
      act(() => duration.focus());
    }
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    toBulk();
    await setCell('Duration, MC1', '9');
    toTimeline();
    const undo = barButton('Undo');
    for (let i = 0; i < 50; i += 1) {
      await act(async () => {
        fireEvent.click(undo);
      });
    }
    expect(barButton('Undo')).toBeDisabled();
    // 52 steps were made: the two oldest titles are out of reach.
    expect(row('S1')).toBeInTheDocument();
    await waitFor(() => expect(sent().at(-1)).toBe('S1'));
  }, 30_000);
});

describe('after Undo or Redo', () => {
  const announced = () => Array.from(document.querySelectorAll('[role="status"].v3-vh')).map((el) => el.textContent?.trim());

  it('says what happened in both views and brings a row outside the visible area under the header', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const rect = jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: -300, bottom: -250, left: 0, right: 0, width: 0, height: 50, x: 0, y: -300, toJSON: () => ({}) });
    jest.mocked(window.scrollTo).mockClear();
    await press('Undo');
    expect(announced()).toContain('Undone: Sermon');
    expect(window.scrollTo).toHaveBeenCalled();
    rect.mockRestore();
    toBulk();
    await press('Redo');
    expect(announced()).toContain('Redone: Message');
  });
});
