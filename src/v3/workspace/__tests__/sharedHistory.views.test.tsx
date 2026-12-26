/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { setupHistoryTests, openEditor, barButton, press, timeline, toBulk, toTimeline, gridBox, setCell, retype, saveEditor } from '../__fixtures__/sharedHistory';
import { barText, pressSave } from '@/v3/bulk/__fixtures__/harness';

/* Issue 307, through the rendered workspace: one history across the Timeline and Bulk edit. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

describe('one history across Timeline and Bulk edit', () => {
  it('walks saved changes from both views back in the order they were made, from either view', async () => {
    const { sent, send } = timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    toBulk();
    const minutes = (gridBox('Duration, MC1') as HTMLInputElement).value;
    await setCell('Duration, MC1', '9');
    await pressSave();
    expect(send).toHaveBeenCalledTimes(2);

    // The Table change is taken back from Cards, though the grid is not on screen: a step in Cards is stored at once.
    toTimeline();
    await press('Undo');
    await waitFor(() => expect(sent()).toEqual([minutes]));
    // And the Cards change from the Table, where it becomes a draft change.
    toBulk();
    await press('Undo');
    await waitFor(() => expect(gridBox('Activity title, row 11')).toHaveValue('Sermon'));
    expect(barText()).toBe('1 change not saved');
    expect(sent()).toEqual([minutes]);
    // With a draft open, Undo again takes that draft change back: a saved step is only reached with no draft.
    await press('Undo');
    await waitFor(() => expect(gridBox('Activity title, row 11')).toHaveValue('Message'));
    expect(sent()).toEqual([minutes]);
  });

  it('keeps the newest 50 steps', async () => {
    const { sent } = timeline();
    toBulk();
    for (let i = 0; i <= 50; i += 1) {
      await setCell('Duration, MC1', String(10 + i));
      await pressSave();
    }
    toTimeline();
    const undo = barButton('Undo');
    for (let i = 0; i < 50; i += 1) {
      await act(async () => {
        fireEvent.click(undo);
      });
    }
    expect(barButton('Undo')).toBeDisabled();
    // 51 steps were made: the oldest, to 10, is out of reach.
    await waitFor(() => expect(sent().at(-1)).toBe('10'));
  });
});

describe('after Undo or Redo', () => {
  const announced = () => Array.from(document.querySelectorAll('[role="status"].v3-vh')).map((el) => el.textContent?.trim());

  it('says what happened in both views and brings a row outside the visible area under the header', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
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
