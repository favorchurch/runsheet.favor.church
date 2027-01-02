/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react';
import { clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { KEYBOARD_MIN_PX, draftCellLabel, keyboardOpen, useKeyboardOpen } from '..';

const WINDOW = window.innerHeight;
const view = (height: number, scale = 1, offsetTop = 0) => ({ innerHeight: 844, visualViewport: { height, scale, offsetTop } });

afterEach(() => {
  clearMedia();
  delete (window as { visualViewport?: unknown }).visualViewport;
});

describe('keyboardOpen (issue 757)', () => {
  it('reads a keyboard from a visual viewport much shorter than the window', () => {
    expect(keyboardOpen(view(500))).toBe(true);
    // Panned down to the caret, the keyboard is as open as before.
    expect(keyboardOpen(view(500, 1, 344))).toBe(true);
    expect(keyboardOpen(view(844))).toBe(false);
    expect(keyboardOpen({ innerHeight: 844, visualViewport: null })).toBe(false);
  });

  it('draws the line between the two under the lowest keyboard, a phone’s on its side', () => {
    expect(keyboardOpen(view(844 - 180))).toBe(true);
    expect(keyboardOpen(view(844 - KEYBOARD_MIN_PX - 1))).toBe(true);
    expect(keyboardOpen(view(844 - KEYBOARD_MIN_PX))).toBe(false);
  });

  it('takes neither a browser bar nor a pinch zoom for one', () => {
    // An address bar and a toolbar, or the strip under a tablet with a real keyboard.
    expect(keyboardOpen(view(744))).toBe(false);
    expect(keyboardOpen(view(422, 2))).toBe(false);
    expect(keyboardOpen(view(250, 2))).toBe(true);
  });
});

describe('useKeyboardOpen', () => {
  const vv = () => {
    const viewport = Object.assign(new EventTarget(), { height: WINDOW, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    return viewport;
  };
  const shrink = (viewport: ReturnType<typeof vv>, by: number) =>
    act(() => {
      viewport.height = WINDOW - by;
      viewport.dispatchEvent(new Event('resize'));
    });
  function Reading() {
    return <>{String(useKeyboardOpen())}</>;
  }

  it('follows the visual viewport on a touch keyboard device', () => {
    mockMedia({ touch: true });
    const viewport = vv();
    const { container } = render(<Reading />);
    expect(container.textContent).toBe('false');
    shrink(viewport, 300);
    expect(container.textContent).toBe('true');
    shrink(viewport, 0);
    expect(container.textContent).toBe('false');
  });

  it('is never true on a desktop', () => {
    mockMedia({ touch: false });
    const viewport = vv();
    const { container } = render(<Reading />);
    shrink(viewport, 300);
    expect(container.textContent).toBe('false');
  });
});

describe('draftCellLabel with the Save bar away', () => {
  it('reads a change a Save could not send, or cannot send offline, as not saved', () => {
    for (const save of ['failed', 'offline'] as const) expect(draftCellLabel('changed', save)).toEqual({ state: 'Not saved', tone: 'bad' });
    expect(draftCellLabel('changed', 'changed')).toEqual({ state: 'Changed', tone: 'pending' });
    expect(draftCellLabel(undefined, 'offline')).toEqual({ state: '', tone: null });
  });
});
