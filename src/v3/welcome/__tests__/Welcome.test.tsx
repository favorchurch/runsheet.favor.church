/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LOOK_KEY } from '@/v3/type-controls/look';
import { TYPE_PREFS_KEY } from '@/v3/type-controls/prefs';
import { applyLook } from '@/v3/type-controls/useLook';
import { applyTypePrefs } from '@/v3/type-controls/useTypePrefs';
import { installAnimate, setViewport } from '@/v3/ui/__fixtures__/animateHarness';
import type { LiveAnswer } from '@/v3/shell/useLiveNavigation';
import { Dialog, getTabbable } from '@/v3/ui';
import { WELCOME_KEY } from '../seen';
import { Welcome } from '../Welcome';

let now = 0;
let online = true;

beforeEach(() => {
  now = 100;
  online = true;
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  applyLook('green');
  applyTypePrefs({ size: 0, font: null });
  jest.spyOn(performance, 'now').mockImplementation(() => now);
  jest.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
});

afterEach(() => jest.restoreAllMocks());

const dialog = () => screen.queryByRole('dialog', { name: 'Look and text size' });
const radio = (name: 'Rosemary' | 'Classic') => screen.getByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });
const status = () => screen.getByRole('status');
const seen = () => window.localStorage.getItem(WELCOME_KEY);
const savedPrefs = () => window.localStorage.getItem(TYPE_PREFS_KEY);

function page(path = '/', live: LiveAnswer = 'quiet') {
  const view = render(<Welcome path={path} live={live} />);
  return {
    ...view,
    go: (nextPath: string, nextLive: LiveAnswer = 'quiet') => view.rerender(<Welcome path={nextPath} live={nextLive} />),
  };
}

describe('the welcome dialog', () => {
  it('has its title, two looks, the size control, the note, and Done and Close', () => {
    page();
    const sheet = dialog()!;
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(within(sheet).getByRole('radiogroup', { name: 'Look' })).toBeInTheDocument();
    expect(within(sheet).getAllByRole('radio').map((el) => el.textContent?.replace(/^MNL 9AM.*Welcome/, ''))).toEqual(['Rosemary', 'Classic']);
    expect(within(sheet).getByRole('group', { name: 'Runsheet text size' })).toHaveTextContent('100%');
    expect(sheet).toHaveTextContent('Change these any time with the Aa button on a runsheet.');
    expect(within(sheet).getByRole('button', { name: 'Done' })).toHaveClass('v3-btn-primary');
    expect(within(sheet).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});

describe('choices (B1)', () => {
  it('preselects Rosemary and 100% when nothing is saved, and saves nothing by opening', () => {
    page();
    expect(radio('Rosemary')).toBeChecked();
    expect(radio('Classic')).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'Runsheet text size' })).toHaveTextContent('100%');
    expect(window.localStorage).toHaveLength(0);
  });

  it('preselects the look and size in effect', () => {
    window.localStorage.setItem(LOOK_KEY, 'classic');
    applyLook('classic');
    window.localStorage.setItem(TYPE_PREFS_KEY, '{"v":2,"size":2}');
    page();
    expect(radio('Classic')).toBeChecked();
    expect(radio('Classic')).toHaveFocus();
    expect(screen.getByRole('group', { name: 'Runsheet text size' })).toHaveTextContent('125%');
  });

  it('applies and saves a look at once, storing Rosemary as green, and says it', () => {
    page();
    fireEvent.click(radio('Classic'));
    expect(radio('Classic')).toBeChecked();
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('classic');
    expect(document.documentElement).toHaveAttribute('data-look', 'classic');
    expect(status()).toHaveTextContent('Look: Classic');
    fireEvent.click(radio('Rosemary'));
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('green');
    expect(document.documentElement).not.toHaveAttribute('data-look');
    expect(status()).toHaveTextContent('Look: Rosemary');
  });

  it('applies and saves a size at once without recording a font, and grows the sample line', () => {
    page();
    fireEvent.click(button('Larger text'));
    expect(savedPrefs()).toBe('{"v":2,"size":1}');
    expect(document.documentElement).toHaveAttribute('data-tc-size', '1');
    expect(status()).toHaveTextContent('Text size: Large, 113%');
    expect(document.querySelector<HTMLElement>('.wl-sample')!.style.getPropertyValue('--wl-k')).toBe('1.125');
  });

  it('keeps a font picked earlier', () => {
    window.localStorage.setItem(TYPE_PREFS_KEY, '{"v":2,"size":0,"font":"inter"}');
    page();
    fireEvent.click(button('Smaller text'));
    expect(savedPrefs()).toBe('{"v":2,"size":-1,"font":"inter"}');
  });

  it.each([
    [-3, 'Smaller text', '63%'],
    [3, 'Larger text', '150%'],
  ])('at size %i marks "%s" disabled, keeps it focusable and does nothing', (size, name, percent) => {
    window.localStorage.setItem(TYPE_PREFS_KEY, `{"v":2,"size":${size}}`);
    page();
    const end = button(name);
    expect(end).toHaveAttribute('aria-disabled', 'true');
    expect(end).not.toBeDisabled();
    end.focus();
    fireEvent.click(end);
    expect(end).toHaveFocus();
    expect(screen.getByRole('group', { name: 'Runsheet text size' })).toHaveTextContent(percent);
    expect(savedPrefs()).toBe(`{"v":2,"size":${size}}`);
    expect(status()).toBeEmptyDOMElement();
  });
});

/** A pointer event at a height and a time, as sheetDrag reads them. */
function pointer(target: Element, type: string, y: number, time: number) {
  const event = new MouseEvent(type, { bubbles: true, clientY: y });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, timeStamp: { value: 1000 + time } });
  fireEvent(target, event);
}

const popState = () => new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));

describe('closing (B2)', () => {
  const closes: [string, () => void | Promise<void>][] = [
    ['Done', () => void fireEvent.click(button('Done'))],
    ['Close', () => void fireEvent.click(button('Close'))],
    ['Escape', () => void fireEvent.keyDown(document, { key: 'Escape' })],
    ['a tap outside', () => void fireEvent.click(document.querySelector('.v3-scrim')!)],
    [
      'Back',
      async () => {
        await act(async () => {
          const popped = popState();
          window.history.back();
          await popped;
        });
      },
    ],
  ];

  it.each(closes)('by %s keeps the choices, stays on the page and records it as seen', async (_name, close) => {
    const view = page();
    fireEvent.click(radio('Classic'));
    fireEvent.click(button('Larger text'));
    expect(seen()).toBeNull();
    await close();
    expect(dialog()).not.toBeInTheDocument();
    expect(seen()).toBe('1');
    expect(window.location.pathname).toBe('/');
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('classic');
    expect(savedPrefs()).toBe('{"v":2,"size":1}');
    view.go('/roster');
    expect(dialog()).not.toBeInTheDocument();
  });

  it('by dragging the sheet down records it as seen', () => {
    const harness = installAnimate();
    setViewport(390);
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(500);
    jest.useFakeTimers({ doNotFake: ['performance'] });
    try {
      page();
      const header = document.querySelector('.v3-sheet-h')!;
      pointer(header, 'pointerdown', 100, 0);
      pointer(header, 'pointermove', 400, 50);
      pointer(header, 'pointerup', 400, 60);
      act(() => jest.advanceTimersByTime(2000));
      act(() => harness.finishAll());
      expect(dialog()).not.toBeInTheDocument();
      expect(seen()).toBe('1');
    } finally {
      jest.useRealTimers();
      harness.restore();
    }
  });

  it('records nothing while open, so a reload shows it again', () => {
    page().unmount();
    expect(seen()).toBeNull();
    page();
    expect(dialog()).toBeInTheDocument();
  });

  it('records nothing and leaves no dialog when the person goes to another page', () => {
    const view = page();
    view.go('/services/5');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.querySelector('.v3-scrim:not([aria-hidden="true"])')).toBeNull();
    expect(seen()).toBeNull();
    view.go('/');
    expect(dialog()).toBeInTheDocument();
  });

  it('records nothing when a Back in the browser leaves the page, not just the dialog', () => {
    page();
    act(() => {
      window.history.replaceState(null, '', '/runsheet');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(dialog()).not.toBeInTheDocument();
    expect(seen()).toBeNull();
  });
});

describe('storage blocked (B3)', () => {
  it.each(['getItem', 'setItem'] as const)('never opens when %s throws, and leaves no key behind', (method) => {
    const spy = jest.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => page()).not.toThrow();
    expect(dialog()).not.toBeInTheDocument();
    spy.mockRestore();
    expect(window.localStorage).toHaveLength(0);
  });
});

describe('where it opens (W1)', () => {
  it.each(['/', '/services', '/roster'])('opens on %s', (path) => {
    page(path);
    expect(dialog()).toBeInTheDocument();
  });

  it.each(['/runsheet', '/services/5', '/offline', '/signin', '/roster/team', '/dev/v3/home-day'])('never opens on %s', (path) => {
    page(path);
    expect(dialog()).not.toBeInTheDocument();
  });
});

describe('when it is decided (W2)', () => {
  it('waits until the shell knows whether a service is running', () => {
    const view = page('/', 'unknown');
    expect(dialog()).not.toBeInTheDocument();
    view.go('/', 'quiet');
    expect(dialog()).toBeInTheDocument();
  });

  it.each(['running', 'failed'] as const)('does not open on an arrival whose answer is %s, and can on the next one', (live) => {
    const view = page('/', live);
    view.go('/', 'quiet');
    expect(dialog()).not.toBeInTheDocument();
    expect(seen()).toBeNull();
    view.go('/roster');
    expect(dialog()).toBeInTheDocument();
  });

  it('does not open on an arrival made offline, even once the connection is back', () => {
    online = false;
    const view = page('/', 'unknown');
    online = true;
    view.go('/', 'quiet');
    expect(dialog()).not.toBeInTheDocument();
  });

  it('does not open when the connection drops before the decision', () => {
    const view = page('/', 'unknown');
    fireEvent(window, new Event('offline'));
    view.go('/', 'quiet');
    expect(dialog()).not.toBeInTheDocument();
  });
});

describe('never mid-use (W3)', () => {
  it.each(['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'])('does not open after a %s, and can on the next arrival', (type) => {
    const view = page('/', 'unknown');
    fireEvent(document.body, new Event(type, { bubbles: true }));
    view.go('/', 'quiet');
    expect(dialog()).not.toBeInTheDocument();
    expect(seen()).toBeNull();
    view.go('/services');
    expect(dialog()).toBeInTheDocument();
  });

  it('counts a press that was made before the page hydrated', () => {
    Object.defineProperty(window.navigator, 'userActivation', { configurable: true, value: { hasBeenActive: true } });
    try {
      const view = page('/', 'quiet');
      expect(dialog()).not.toBeInTheDocument();
      view.go('/roster');
      expect(dialog()).toBeInTheDocument();
    } finally {
      delete (window.navigator as { userActivation?: unknown }).userActivation;
    }
  });

  it('opens after the app scrolls and focuses by itself', () => {
    render(<button type="button">card</button>);
    const view = page('/', 'unknown');
    fireEvent.scroll(window);
    act(() => button('card').focus());
    view.go('/', 'quiet');
    expect(dialog()).toBeInTheDocument();
  });

  /** The window's scroll events, each at a real scrollY, as a drag or a jump sends them. */
  const scrollThrough = (...positions: number[]) =>
    positions.forEach((y) => {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
      fireEvent.scroll(window);
    });

  describe('a drag of the window scrollbar, seen only as scrolling', () => {
    afterEach(() => Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 }));

    it('does not open after scrolling through three positions, and can on the next arrival', () => {
      const view = page('/', 'unknown');
      scrollThrough(40, 90, 150);
      view.go('/', 'quiet');
      expect(dialog()).not.toBeInTheDocument();
      expect(seen()).toBeNull();
      view.go('/services');
      expect(dialog()).toBeInTheDocument();
    });

    it.each([
      ['a jump to the top and one to a kept position', [0, 320]],
      ['repeated events at one position', [200, 200, 200, 200]],
    ])('opens after %s', (_why, positions) => {
      const view = page('/', 'unknown');
      scrollThrough(...positions);
      view.go('/', 'quiet');
      expect(dialog()).toBeInTheDocument();
    });

    it('counts each arrival by itself', () => {
      const view = page('/', 'unknown');
      scrollThrough(40, 90);
      view.go('/roster', 'unknown');
      scrollThrough(150);
      view.go('/roster', 'quiet');
      expect(dialog()).toBeInTheDocument();
    });

    it('does not count an inner scroller', () => {
      render(<div data-testid="inner" />);
      const view = page('/', 'unknown');
      [40, 90, 150].forEach((y) => {
        Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
        fireEvent.scroll(screen.getByTestId('inner'));
      });
      view.go('/', 'quiet');
      expect(dialog()).toBeInTheDocument();
    });
  });

  it.each([
    [4000, true],
    [4001, false],
  ])('decided %i ms after a move to the page opens: %s', (after, opens) => {
    const view = page('/services/5');
    now = 10_000;
    view.go('/', 'unknown');
    now = 10_000 + after;
    view.go('/', 'quiet');
    expect(Boolean(dialog())).toBe(opens);
  });

  it('does not open while another dialog is open, and ignores a closed one kept in the page', () => {
    const other = render(
      <Dialog open onClose={() => undefined} title="Account">
        <p>Account</p>
      </Dialog>,
    );
    const view = page();
    expect(dialog()).not.toBeInTheDocument();
    expect(seen()).toBeNull();
    other.unmount();
    render(<div role="dialog" aria-label="Text" aria-hidden="true" />);
    view.go('/roster');
    expect(dialog()).toBeInTheDocument();
  });

  it.each([
    [4000, true],
    [4001, false],
  ])('waits while the page is still its placeholder: cleared at %i ms it opens: %s', (clearedAt, opens) => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    const main = document.body.appendChild(document.createElement('main'));
    try {
      main.innerHTML = '<ul class="v3-pg-sk"></ul>';
      page('/roster'); // the load arrival is at 0
      expect(dialog()).not.toBeInTheDocument();
      main.innerHTML = '';
      now = clearedAt;
      act(() => jest.advanceTimersByTime(100));
      expect(Boolean(dialog())).toBe(opens);
    } finally {
      main.remove();
      jest.useRealTimers();
    }
  });
});

describe('never interrupted (W4)', () => {
  it('stays open when a service starts, the read is refreshed or fails, or the page renders again', () => {
    const view = page();
    for (const live of ['running', 'unknown', 'failed', 'quiet'] as const) {
      view.go('/', live);
      expect(dialog()).toBeInTheDocument();
    }
    fireEvent.click(radio('Classic'));
    expect(dialog()).toBeInTheDocument();
    expect(seen()).toBeNull();
  });

  it('never opens again after a close, also in a tab that is open already', () => {
    const view = page('/services/5');
    window.localStorage.setItem(WELCOME_KEY, '1'); // closed in another tab
    view.go('/');
    expect(dialog()).not.toBeInTheDocument();
  });
});

describe('keyboard and screen reader (A1)', () => {
  const press = (key: string, shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key, shiftKey });

  it('starts on the chosen look and goes Smaller, Larger, Done, Close and round again with Tab', () => {
    page();
    expect(radio('Rosemary')).toHaveFocus();
    expect(radio('Rosemary')).toHaveAttribute('tabindex', '0');
    expect(radio('Classic')).toHaveAttribute('tabindex', '-1');
    const stops = [radio('Rosemary'), button('Smaller text'), button('Larger text'), button('Done'), button('Close')];
    // The dialog's trap moves focus only at the ends; between them the browser follows DOM order.
    const tabbable = getTabbable(dialog()!);
    expect(tabbable).toEqual([stops[4], ...stops.slice(0, 4)]);
    button('Done').focus();
    press('Tab');
    expect(button('Close')).toHaveFocus();
    press('Tab', true);
    expect(button('Done')).toHaveFocus();
  });

  it.each(['altKey', 'metaKey', 'ctrlKey'])('leaves an arrow with %s to the browser', (modifier) => {
    page();
    expect(fireEvent.keyDown(radio('Rosemary'), { key: 'ArrowLeft', [modifier]: true })).toBe(true);
    expect(radio('Rosemary')).toBeChecked();
    expect(window.localStorage.getItem(LOOK_KEY)).toBeNull();
  });

  it.each(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'])('%s moves to and chooses the other look, and back', (key) => {
    page();
    press(key);
    expect(radio('Classic')).toBeChecked();
    expect(radio('Classic')).toHaveFocus();
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('classic');
    press(key);
    expect(radio('Rosemary')).toBeChecked();
    expect(radio('Rosemary')).toHaveFocus();
  });

  it('keeps the looks as native buttons, so Space chooses', () => {
    page();
    for (const name of ['Rosemary', 'Classic'] as const) {
      expect(radio(name).tagName).toBe('BUTTON');
      expect(radio(name)).toHaveAttribute('type', 'button');
    }
  });

  it('has a polite status that is empty on open, also the next time', () => {
    const view = page();
    expect(status()).toHaveAttribute('aria-live', 'polite');
    expect(status()).toBeEmptyDOMElement();
    fireEvent.click(radio('Classic'));
    view.go('/services/5');
    view.go('/');
    expect(status()).toBeEmptyDOMElement();
  });

  it('hides the previews and the sample line from screen readers', () => {
    page();
    const drawings = document.querySelectorAll('.wl-pv, .wl-sample');
    expect(drawings).toHaveLength(3);
    drawings.forEach((el) => expect(el).toHaveAttribute('aria-hidden', 'true'));
    expect(radio('Rosemary')).toHaveAccessibleName('Rosemary');
    expect(radio('Classic')).toHaveAccessibleName('Classic');
  });
});
