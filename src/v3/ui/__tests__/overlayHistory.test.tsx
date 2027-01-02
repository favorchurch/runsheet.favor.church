/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { STEP_KEY } from '@/v3/draft/leave/guard';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { Dialog } from '../Dialog';
import {
  afterOverlayStep,
  holdStepsFor,
  isOverlayStep,
  leavingWithOverlay,
  NoOverlayEntry,
  onceStepsLand,
  openOverlayCount,
  OVERLAY_KEY,
  releaseOverlayEntry,
  silentStepPending,
  useOverlayHistory,
  withoutOverlay,
} from '../overlayHistory';

const tick = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
// jsdom delivers popstate on a later task, so wait for that event rather than a fixed delay.
const nextPopState = () => new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
const back = async () => {
  const popped = nextPopState();
  window.history.back();
  await act(async () => {
    await popped;
  });
};
const marked = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_KEY];

function Sheet({ name, onBack }: { name: string; onBack: () => void }) {
  useOverlayHistory(true, onBack);
  return <p>{name} open</p>;
}

function Two() {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOuter(true)}>
        Open outer
      </button>
      <button type="button" onClick={() => setInner(true)}>
        Open inner
      </button>
      <button type="button" onClick={() => setOuter(false)}>
        Close outer
      </button>
      <button type="button" onClick={() => setInner(false)}>
        Close inner
      </button>
      {outer ? <Sheet name="Outer" onBack={() => setOuter(false)} /> : null}
      {inner ? <Sheet name="Inner" onBack={() => setInner(false)} /> : null}
    </>
  );
}

beforeEach(async () => {
  // Start every test on a plain entry.
  window.history.replaceState(null, '', '/services/1');
  await tick();
});

describe('Back closes the top overlay (issue 342)', () => {
  it('gives an open overlay one entry at the same address; Back closes it and the page stays', async () => {
    render(<Two />);
    const before = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    expect(window.history.length).toBe(before + 1);
    expect(marked()).toEqual(expect.any(String));
    expect(window.location.pathname).toBe('/services/1');
    await back();
    expect(screen.queryByText('Outer open')).not.toBeInTheDocument();
    expect(marked()).toBeUndefined();
    expect(window.location.pathname).toBe('/services/1');
  });

  it('goes back over the entry when the overlay is closed by its own controls', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    const id = marked();
    const popped = nextPopState();
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await act(async () => {
      await popped;
    });
    expect(marked()).toBeUndefined();
    expect(marked()).not.toBe(id);
  });

  it.each(['lands late', 'never lands'])('an overlay opened while a closed one steps back gets its entry when that step %s, and one Back closes it', async (how) => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    const realBack = window.history.back.bind(window.history);
    const held = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await tick();
    expect(held).toHaveBeenCalledTimes(1);
    expect(silentStepPending()).toBe(true);
    const length = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: 'Open inner' }));
    expect(window.history.length).toBe(length);
    held.mockRestore();
    if (how === 'lands late') {
      const popped = nextPopState();
      realBack();
      await act(async () => {
        await popped;
      });
    } else {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 2100)));
    }
    expect(silentStepPending()).toBe(false);
    expect(screen.getByText('Inner open')).toBeInTheDocument();
    expect(marked()).toEqual(expect.any(String));
    await back();
    expect(screen.queryByText('Inner open')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/services/1');
  });

  it('closes only the innermost of two overlays per Back', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open inner' }));
    await back();
    expect(screen.queryByText('Inner open')).not.toBeInTheDocument();
    expect(screen.getByText('Outer open')).toBeInTheDocument();
    await back();
    expect(screen.queryByText('Outer open')).not.toBeInTheDocument();
  });

  it('says a Back that only closed an overlay is an overlay step', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    let seen: boolean | null = null;
    const listener = () => {
      seen = isOverlayStep();
    };
    // Registered after the module's own listener, as a component's would be.
    window.addEventListener('popstate', listener);
    await back();
    window.removeEventListener('popstate', listener);
    expect(seen).toBe(true);
  });

  it('takes no history entry for an overlay that is to have none (issue 542)', async () => {
    const length = window.history.length;
    render(
      <NoOverlayEntry.Provider value>
        <Sheet name="Question" onBack={() => undefined} />
      </NoOverlayEntry.Provider>,
    );
    await tick();
    expect(window.history.length).toBe(length);
    expect(marked()).toBeUndefined();
    expect(openOverlayCount()).toBe(0);
  });

  it('keeps one entry under strict mode', async () => {
    const push = jest.spyOn(window.history, 'pushState');
    const back = jest.spyOn(window.history, 'back');
    render(
      <StrictMode>
        <Sheet name="Strict" onBack={() => undefined} />
      </StrictMode>,
    );
    await tick();
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
    expect(marked()).toEqual(expect.any(String));
    push.mockRestore();
    back.mockRestore();
  });

  it('never goes back when a control in the overlay navigates away', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    const length = window.history.length;
    leavingWithOverlay();
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await tick();
    // The entry stays; the navigation that follows is never undone.
    expect(window.history.length).toBe(length);
    expect(marked()).toEqual(expect.any(String));
  });

  it('closes a Dialog on Back, through its own onClose', async () => {
    const onClose = jest.fn();
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog
          open={open}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          title="Share"
        >
          <p>Link</p>
        </Dialog>
      );
    }
    render(<Host />);
    expect(screen.getByRole('dialog', { name: 'Share' })).toBeInTheDocument();
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Share' })).not.toBeInTheDocument();
  });

  it('keeps an overlay that refuses to close, and its entry, so the next Back still closes it (review S2)', async () => {
    let busy = true;
    const onBack = jest.fn();
    function Busy() {
      useOverlayHistory(true, onBack, { canClose: () => !busy });
      return <p>Saving</p>;
    }
    render(<Busy />);
    await back();
    expect(onBack).not.toHaveBeenCalled();
    expect(marked()).toEqual(expect.any(String));
    busy = false;
    await back();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('hands the entry of an overlay closing to one opening in the same moment, leaving no dead step (review N2)', async () => {
    function Swap() {
      const [which, setWhich] = useState<'a' | 'b' | null>('a');
      return (
        <>
          <button type="button" onClick={() => setWhich('b')}>
            Swap
          </button>
          {which === 'a' ? <Sheet name="A" onBack={() => setWhich(null)} /> : null}
          {which === 'b' ? <Sheet name="B" onBack={() => setWhich(null)} /> : null}
        </>
      );
    }
    render(<Swap />);
    const push = jest.spyOn(window.history, 'pushState');
    const goBack = jest.spyOn(window.history, 'back');
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    await tick();
    expect(push).not.toHaveBeenCalled();
    expect(goBack).not.toHaveBeenCalled();
    expect(screen.getByText('B open')).toBeInTheDocument();
    push.mockRestore();
    goBack.mockRestore();
    await back();
    expect(screen.queryByText('B open')).not.toBeInTheDocument();
    expect(marked()).toBeUndefined();
  });
});

describe('steps other features take while an overlay is open (review of #376)', () => {
  it('a view pushed while the editor is open is not undone when the editor closes', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    act(() => {
      window.history.pushState(withoutOverlay(window.history.state), '', '/services/1?view=bulk');
    });
    expect(marked()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await tick();
    expect(window.location.search).toBe('?view=bulk');
    // Back steps over the editor's old entry to the page under it.
    await back();
    await tick();
    expect(window.location.search).toBe('');
    expect(marked()).toBeUndefined();
  });

  it('an entry released from the overlay is landed on by Back, not stepped over', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    act(() => {
      releaseOverlayEntry();
      window.history.replaceState(window.history.state, '', '/services/1?compare=k1');
    });
    expect(marked()).toBeUndefined();
    expect(openOverlayCount()).toBe(0);
    act(() => {
      window.history.pushState(null, '', '/services/2');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await tick();
    expect(window.location.pathname).toBe('/services/2');
    await back();
    await tick();
    expect(window.location.pathname + window.location.search).toBe('/services/1?compare=k1');
  });

  it('counts an open overlay after its page rewrote the query', async () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    act(() => {
      window.history.replaceState(window.history.state, '', '/services/1?tab=team');
    });
    expect(openOverlayCount()).toBe(1);
  });
});

/** What the app router's HistoryUpdater does on a late server answer: its own keys only. */
const routerReplace = (url = window.location.href) => window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [] }, '', url);

describe("the app router rewrites an open overlay's entry (issue 759)", () => {
  // Past the second that leavingWithOverlay() holds, set by a test above.
  beforeAll(() => new Promise((resolve) => setTimeout(resolve, 1050)));
  const open = () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    return marked();
  };
  const closeOuter = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    await tick();
  };

  it('keeps the mark, so closing still steps back to the entry under it', async () => {
    window.history.replaceState({ under: true }, '');
    const id = open();
    act(() => routerReplace());
    expect(marked()).toBe(id);
    // The leave guard's own wrapping of replaceState still numbers the entry.
    expect(window.history.state).toMatchObject({ __NA: true, [STEP_KEY]: expect.any(Number) });
    await closeOuter();
    expect(window.history.state).toMatchObject({ under: true });
    expect(marked()).toBeUndefined();
  });

  it.each<[string, () => void]>([
    ['to another page', () => routerReplace('/services/2')],
    ['on an entry pushed without the mark', () => (window.history.pushState(withoutOverlay(window.history.state), '', '?view=bulk'), routerReplace())],
    ['once the entry was released', () => (releaseOverlayEntry(), routerReplace())],
  ])('adds no mark to a replace %s', async (_name, replace) => {
    open();
    const goBack = jest.spyOn(window.history, 'back');
    act(replace);
    expect(marked()).toBeUndefined();
    await closeOuter();
    expect(goBack).not.toHaveBeenCalled();
    goBack.mockRestore();
  });

  it('adds no mark between a close and its step back', async () => {
    open();
    const goBack = jest.spyOn(window.history, 'back');
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    routerReplace();
    expect(marked()).toBeUndefined();
    await tick();
    expect(goBack).not.toHaveBeenCalled();
    goBack.mockRestore();
  });

  it('adds no mark once the overlay was closed by Back', async () => {
    open();
    await back();
    act(() => routerReplace());
    expect(marked()).toBeUndefined();
  });
});

describe('an action that waits for the step back of a closed overlay (issue 759)', () => {
  const openAndClose = () => {
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
  };
  const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

  it('runs at once with no step pending', () => {
    const action = jest.fn();
    afterOverlayStep(action);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("waits from the close, and runs after every listener of the step's popstate", async () => {
    const order: string[] = [];
    const router = () => order.push('router');
    openAndClose();
    window.addEventListener('popstate', router);
    afterOverlayStep(() => order.push('action'));
    expect(order).toEqual([]);
    await tick();
    window.removeEventListener('popstate', router);
    expect(order).toEqual(['router', 'action']);
  });

  it('runs once the close turns out to need no step', async () => {
    const action = jest.fn();
    render(<Two />);
    fireEvent.click(screen.getByRole('button', { name: 'Open outer' }));
    leavingWithOverlay();
    fireEvent.click(screen.getByRole('button', { name: 'Close outer' }));
    afterOverlayStep(action);
    expect(action).not.toHaveBeenCalled();
    await wait(0);
    expect(action).toHaveBeenCalledTimes(1);
    // leavingWithOverlay() holds for a second: the next test starts after it.
    await wait(1050);
  });

  it('runs only the later of two, and neither once dropped', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const third = jest.fn();
    openAndClose();
    const dropFirst = afterOverlayStep(first);
    afterOverlayStep(second);
    // Dropping the replaced one leaves the later one waiting.
    dropFirst();
    await tick();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    cleanup();
    openAndClose();
    afterOverlayStep(third)();
    await tick();
    expect(third).not.toHaveBeenCalled();
  });

  it('runs every onceStepsLand caller anyway, once each, when the step never lands', async () => {
    const real = window.history.back.bind(window.history);
    const never = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const first = jest.fn();
    const second = jest.fn();
    openAndClose();
    onceStepsLand(first);
    onceStepsLand(second);
    await wait(600);
    expect(first).not.toHaveBeenCalled();
    await wait(600);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    never.mockRestore();
    const popped = nextPopState();
    real();
    await act(async () => {
      await popped;
    });
    await tick();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('runs once anyway when the step never lands, and not again if it lands late', async () => {
    const real = window.history.back.bind(window.history);
    const never = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const action = jest.fn();
    openAndClose();
    afterOverlayStep(action);
    await wait(600);
    expect(action).not.toHaveBeenCalled();
    await wait(600);
    expect(action).toHaveBeenCalledTimes(1);
    never.mockRestore();
    const popped = nextPopState();
    real();
    await act(async () => {
      await popped;
    });
    await tick();
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe('a step back held for work still in flight (issue 759)', () => {
  // Past the second that leavingWithOverlay() holds, set by a test above.
  beforeAll(() => new Promise((resolve) => setTimeout(resolve, 1050)));
  const wait = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  let answer: () => Promise<void>;
  let goBack: jest.SpyInstance;
  beforeEach(() => {
    window.history.replaceState({ under: true }, '');
    let settle!: () => void;
    void holdStepsFor(new Promise<void>((resolve) => (settle = resolve)));
    answer = async () => {
      await act(async () => settle());
      await wait();
    };
    const real = window.history.back.bind(window.history);
    goBack = jest.spyOn(window.history, 'back').mockImplementation(() => real());
  });
  afterEach(async () => {
    await answer();
    goBack.mockRestore();
  });

  /** An overlay opened and closed, its step back held. */
  const held = async () => {
    render(<Two />);
    press('Open outer');
    const id = marked();
    press('Close outer');
    await wait();
    expect(goBack).not.toHaveBeenCalled();
    return id;
  };

  it('steps once the work has settled, and runs what waits only after it', async () => {
    await held();
    const action = jest.fn();
    const left = jest.fn();
    afterOverlayStep(action);
    onceStepsLand(left);
    // Longer than either gives a step it has made.
    await wait(1_200);
    expect(action).not.toHaveBeenCalled();
    expect(left).not.toHaveBeenCalled();
    await answer();
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    expect(left).toHaveBeenCalledTimes(1);
    expect(marked()).toBeUndefined();
    expect(window.history.state).toMatchObject({ under: true });
  });

  it('gives the step up at the cap: never made, no mark, what waits runs, and the call still out holds the next one too', async () => {
    await held();
    const action = jest.fn();
    const left = jest.fn();
    const router = jest.fn();
    afterOverlayStep(action);
    onceStepsLand(left);
    window.addEventListener('popstate', router);
    await wait(5_100);
    window.removeEventListener('popstate', router);
    expect(action).toHaveBeenCalledTimes(1);
    expect(left).toHaveBeenCalledTimes(1);
    expect(router).not.toHaveBeenCalled();
    expect(goBack).not.toHaveBeenCalled();
    expect(marked()).toBeUndefined();
    expect(openOverlayCount()).toBe(0);
    press('Open outer');
    press('Close outer');
    await wait();
    expect(goBack).not.toHaveBeenCalled();
    expect(marked()).toEqual(expect.any(String));
    await wait(5_100);
    expect(marked()).toBeUndefined();
    await answer();
    expect(goBack).not.toHaveBeenCalled();
  }, 20_000);

  it('keeps the mark of a step already dropped for a navigation, also past the cap', async () => {
    const id = await held();
    act(() => leavingWithOverlay());
    await wait(5_100);
    await answer();
    expect(marked()).toBe(id);
    expect(goBack).not.toHaveBeenCalled();
  }, 15_000);

  it('leaves an entry closed under the given-up one where it is, for a later Back to step over', async () => {
    render(<Two />);
    press('Open outer');
    press('Open inner');
    press('Close inner');
    await wait();
    press('Close outer');
    await wait(5_100);
    await answer();
    expect(goBack).not.toHaveBeenCalled();
    // The person's Back, and the step over what it lands on.
    await ownBack();
    expect(goBack).toHaveBeenCalledTimes(2);
    expect(window.history.state).toMatchObject({ under: true });
  }, 15_000);

  it("keeps the entry's mark through the app router's rewrite, so the step is still made", async () => {
    const id = await held();
    act(() => routerReplace());
    expect(marked()).toBe(id);
    await answer();
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['another page was pushed', () => window.history.pushState(null, '', '/services/2')],
    ["the entry was rewritten to another address", () => routerReplace('?view=bulk')],
    ['the entry was released', () => releaseOverlayEntry()],
    ['a control navigates away', () => leavingWithOverlay()],
    [
      'a link to another page was followed',
      () => {
        const link = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/roster', textContent: 'Roster' }));
        link.addEventListener('click', (event) => event.preventDefault());
        fireEvent.click(link);
        link.remove();
      },
    ],
  ])('makes no step once %s', async (_name, move) => {
    await held();
    act(() => move());
    await wait(1_050);
    await answer();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('still counts its entry for a Back that leaves the page', async () => {
    await held();
    expect(openOverlayCount()).toBe(1);
    await answer();
    expect(openOverlayCount()).toBe(0);
  });

  /** The person's Back off a held entry: nothing later on the page hears it. */
  const ownBack = async () => {
    await act(async () => window.history.back());
    await wait(100);
  };

  it("drops what waited for the step once the person's own Back has taken it", async () => {
    await held();
    const action = jest.fn();
    const left = jest.fn();
    afterOverlayStep(action);
    onceStepsLand(left);
    await ownBack();
    await answer();
    await wait(1_100);
    expect(action).not.toHaveBeenCalled();
    // Presence still leaves.
    expect(left).toHaveBeenCalledTimes(1);
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('lets the router hear a move to another address while a step is held, and makes no step', async () => {
    window.history.pushState({ under: true }, '', '/services/1?view=bulk');
    await held();
    const router = jest.fn();
    window.addEventListener('popstate', router);
    const popped = nextPopState();
    await act(async () => {
      window.history.go(-2);
      await popped;
    });
    window.removeEventListener('popstate', router);
    await answer();
    expect(router).toHaveBeenCalledTimes(1);
    expect(goBack).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it("holds the step over the entry below after the person's own Back took the one above", async () => {
    render(<Two />);
    press('Open outer');
    press('Open inner');
    press('Close inner');
    await wait();
    press('Close outer');
    await wait();
    // The person's Back: it takes the inner entry, and the outer one still waits for the work in flight.
    await ownBack();
    expect(goBack).toHaveBeenCalledTimes(1);
    await answer();
    await wait();
    expect(goBack).toHaveBeenCalledTimes(2);
    expect(window.history.state).toMatchObject({ under: true });
  });

  it('gives an overlay opened while a step is on its way the entry that step lands on, when that one is held in turn', async () => {
    render(<Two />);
    press('Open outer');
    press('Open inner');
    press('Close inner');
    await wait();
    press('Close outer');
    await wait();
    // The step over the inner entry is asked for, and slow.
    goBack.mockImplementationOnce(() => undefined);
    await answer();
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(silentStepPending()).toBe(true);
    let settle!: () => void;
    void holdStepsFor(new Promise<void>((resolve) => (settle = resolve)));
    press('Open inner');
    await act(async () => window.History.prototype.back.call(window.history));
    await wait(100);
    // It landed on the outer's entry, whose own step is held: the overlay took that entry over.
    expect(screen.getByText('Inner open')).toBeInTheDocument();
    expect(marked()).toEqual(expect.any(String));
    await act(async () => settle());
    await wait(100);
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Inner open')).toBeInTheDocument();
    await ownBack();
    expect(screen.queryByText('Inner open')).not.toBeInTheDocument();
    expect(window.history.state).toMatchObject({ under: true });
  });

  it('steps over both entries when an overlay closes under one whose step is held', async () => {
    render(<Two />);
    press('Open outer');
    press('Open inner');
    press('Close inner');
    await wait();
    press('Close outer');
    await wait();
    expect(goBack).not.toHaveBeenCalled();
    await answer();
    await wait();
    expect(goBack).toHaveBeenCalledTimes(2);
    expect(window.history.state).toMatchObject({ under: true });
  });
});
