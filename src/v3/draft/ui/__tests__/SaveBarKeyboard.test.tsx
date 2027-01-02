/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { useState } from 'react';
import { clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { SaveBar } from '../SaveBar';
import type { DraftBarState } from '../words';

const WINDOW = window.innerHeight;
const nothing = () => undefined;
let viewport: EventTarget & { height: number; offsetTop: number; scale: number };

const keyboard = (open: boolean) =>
  act(() => {
    viewport.height = open ? WINDOW - 300 : WINDOW;
    viewport.dispatchEvent(new Event('resize'));
  });
const bar = () => document.querySelector('.v3-dbar') as HTMLElement;
const changed = <SaveBar state={{ kind: 'changed', count: 1 }} onCancel={nothing} onSave={nothing} onReview={nothing} />;

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: WINDOW, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
});
afterEach(() => {
  clearMedia();
  delete (window as { visualViewport?: unknown }).visualViewport;
});

describe('SaveBar under the on-screen keyboard (issue 757)', () => {
  it('has no buttons while the keyboard is open, and keeps the same live region and message', () => {
    mockMedia({ touch: true });
    render(changed);
    const message = screen.getByRole('status');
    const said: MutationRecord[] = [];
    const watch = new MutationObserver((records) => said.push(...records));
    watch.observe(message, { childList: true, characterData: true, subtree: true });

    keyboard(true);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
    expect(bar()).toHaveAttribute('data-keyboard', 'true');
    expect(screen.getByRole('status')).toBe(message);

    keyboard(false);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancel', 'Save']);
    expect(bar()).not.toHaveAttribute('data-keyboard');
    expect(screen.getByRole('status')).toBe(message);
    expect(message).toHaveTextContent('1 change not saved');
    expect([...said, ...watch.takeRecords()]).toEqual([]);
    watch.disconnect();
  });

  it('stays as it is on a desktop, and a press takes the focus as ever', () => {
    mockMedia({ touch: false });
    render(changed);
    keyboard(true);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(bar()).not.toHaveAttribute('data-keyboard');
    expect(fireEvent.mouseDown(save)).toBe(true);
  });

  it.each<[string, DraftBarState]>([
    ['Save', { kind: 'changed', count: 1 }],
    ['Cancel', { kind: 'changed', count: 1 }],
    ['Review', { kind: 'review', review: 1, count: 1 }],
  ])('on a touch screen %s takes no focus at the press, and runs the field’s blur first', (name, state) => {
    mockMedia({ touch: true });
    const acted = jest.fn();
    function Typing() {
      const [words, setWords] = useState('composing');
      const act = () => acted(words);
      return (
        <>
          <input aria-label="Cell" onBlur={() => setWords('committed')} />
          <SaveBar state={state} onCancel={act} onSave={act} onReview={act} />
        </>
      );
    }
    render(<Typing />);
    const field = screen.getByRole('textbox', { name: 'Cell' });
    act(() => field.focus());
    const button = screen.getByRole('button', { name });
    expect(fireEvent.mouseDown(button)).toBe(false);
    expect(field).toHaveFocus();
    fireEvent.click(button);
    expect(button).toHaveFocus();
    expect(acted).toHaveBeenCalledWith('committed');
  });

  it('takes no height, and nothing keeps room for it', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'draft.css'), 'utf8');
    expect(css).toMatch(/\.v3-dbar\[data-keyboard\] \{[^}]*position: absolute;[^}]*height: 1px;[^}]*min-height: 0;[^}]*padding: 0;/);
    // Each rule that lifts something over the bar passes over one the keyboard has put away.
    const lifting = css.split('\n').filter((line) => line.includes(':has(') && line.includes(".v3-dbar:not([data-tone='none']"));
    expect(lifting).toHaveLength(2);
    for (const line of lifting) expect(line).toContain('[data-keyboard]');
  });
});
