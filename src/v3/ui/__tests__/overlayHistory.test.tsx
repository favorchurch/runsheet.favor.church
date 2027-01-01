/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { Dialog } from '../Dialog';
import {
  isOverlayStep,
  leavingWithOverlay,
  NoOverlayEntry,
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
