/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SaveBar, type SaveBarProps } from '../SaveBar';
import type { DraftBarState } from '../words';

const handlers = () => ({ onCancel: jest.fn(), onSave: jest.fn(), onReview: jest.fn() });

function bar(state: DraftBarState | null, props: Partial<SaveBarProps> = {}) {
  const spies = handlers();
  const view = render(<SaveBar state={state} {...spies} {...props} />);
  const root = view.container.firstElementChild as HTMLElement;
  const again = (next: DraftBarState | null) => view.rerender(<SaveBar state={next} {...spies} {...props} />);
  return { ...view, spies, root, again };
}

const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent);

afterEach(() => jest.useRealTimers());

describe('SaveBar (issue 542)', () => {
  it.each<[DraftBarState, string, string[]]>([
    [{ kind: 'changed', count: 6 }, '6 changes not saved', ['Cancel', 'Save']],
    [{ kind: 'saving', count: 6 }, 'Saving 6 changes', ['Cancel', 'Saving']],
    [{ kind: 'saved' }, 'Saved', []],
    [{ kind: 'failed', count: 6 }, 'Could not save · 6 changes are still here', ['Cancel', 'Try again']],
    [{ kind: 'failed', count: 6, outdated: true }, 'Not saved, reload the page first', ['Cancel', 'Save']],
    [{ kind: 'partly', notSaved: 1, saved: 5 }, '1 not saved · 5 saved', ['Cancel', 'Try again']],
    [{ kind: 'review', review: 1, count: 6 }, '1 to review · 6 changes not saved', ['Cancel', 'Review']],
    [{ kind: 'offline', count: 6 }, '6 changes · offline, kept on this device', ['Cancel', 'Save']],
  ])('%o has its tone, an icon, the words and the buttons', (state, words, names) => {
    const { root } = bar(state);
    expect(root).toHaveAttribute('data-tone', state.kind);
    const message = screen.getByRole('status');
    expect(message.textContent).toBe(words);
    // The dot of "changed" is a span; every other state has an svg.
    expect(message.querySelector(state.kind === 'changed' ? '.v3-dot' : 'svg')).not.toBeNull();
    expect(buttons()).toEqual(names);
  });

  it('sends Cancel, Save, Try again and Review to their own handlers', () => {
    const { spies, again } = bar({ kind: 'changed', count: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    again({ kind: 'failed', count: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    again({ kind: 'review', review: 1, count: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(spies.onCancel).toHaveBeenCalledTimes(1);
    expect(spies.onSave).toHaveBeenCalledTimes(2);
    expect(spies.onReview).toHaveBeenCalledTimes(1);
  });

  it('takes no press while saving, and no Save while offline', () => {
    const { spies, again } = bar({ kind: 'saving', count: 6 });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Saving' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    again({ kind: 'offline', count: 6 });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(spies.onCancel).not.toHaveBeenCalled();
    expect(spies.onSave).not.toHaveBeenCalled();
  });

  it('keeps one live region from before the first change, and writes to it once per change', () => {
    const { again, root } = bar(null);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    expect(root).toHaveAttribute('data-tone', 'none');
    expect(buttons()).toEqual([]);
    const observer = new MutationObserver(() => undefined);
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    again({ kind: 'changed', count: 1 });
    expect(screen.getByRole('status')).toBe(region);
    expect(observer.takeRecords().length).toBeGreaterThan(0);
    // Another letter in the same cell: the same state and count.
    again({ kind: 'changed', count: 1 });
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it('leaves 2 seconds after Saved, and comes back with the next change', () => {
    jest.useFakeTimers();
    const { again, root } = bar({ kind: 'saving', count: 6 });
    again({ kind: 'saved' });
    act(() => void jest.advanceTimersByTime(1999));
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    act(() => void jest.advanceTimersByTime(1));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(root).toHaveAttribute('data-tone', 'none');
    again({ kind: 'changed', count: 1 });
    expect(screen.getByRole('status')).toHaveTextContent('1 change not saved');
    again({ kind: 'saved' });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('tells the host once when Saved has had its time', () => {
    jest.useFakeTimers();
    const onLeft = jest.fn();
    const { again } = bar({ kind: 'saved' }, { onLeft });
    act(() => void jest.advanceTimersByTime(1999));
    again({ kind: 'saved' });
    expect(onLeft).not.toHaveBeenCalled();
    act(() => void jest.advanceTimersByTime(5000));
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it('gives a change made within the 2 seconds its own bar, which stays', () => {
    jest.useFakeTimers();
    const { again } = bar({ kind: 'saved' });
    act(() => void jest.advanceTimersByTime(1000));
    again({ kind: 'changed', count: 1 });
    act(() => void jest.advanceTimersByTime(5000));
    expect(screen.getByRole('status')).toHaveTextContent('1 change not saved');
  });
});
