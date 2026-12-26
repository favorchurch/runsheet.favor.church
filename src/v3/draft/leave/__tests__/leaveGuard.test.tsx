/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext, useState, type MouseEvent } from 'react';

// Added before the guard is loaded: it must still be heard first.
const early = jest.fn();
window.addEventListener('popstate', early);

/* eslint-disable @typescript-eslint/no-var-requires */
const { useLeaveGuard } = require('../useLeaveGuard') as typeof import('../useLeaveGuard');
const { guardRouter } = require('../guardRouter') as typeof import('../guardRouter');
const { askToLeave, getPending, STEP_KEY } = require('../guard') as typeof import('../guard');
const { Dialog } = require('@/v3/ui/Dialog') as typeof import('@/v3/ui/Dialog');
const { OVERLAY_KEY } = require('@/v3/ui/overlayHistory') as typeof import('@/v3/ui/overlayHistory');
const { useViewParam } = require('@/v3/workspace/useViewParam') as typeof import('@/v3/workspace/useViewParam');

const tick = () => act(async () => new Promise((resolve) => setTimeout(resolve, 40)));

const followed = jest.fn();
const saved = jest.fn<Promise<boolean>, []>();
const discarded = jest.fn();
const pushed = jest.fn();
const replaced = jest.fn();
const ran = jest.fn();

const router = { push: pushed, replace: replaced, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() } as unknown as AppRouterInstance;

function follow(event: MouseEvent) {
  followed();
  event.preventDefault();
}

function Screen({ startDirty = true }: { startDirty?: boolean }) {
  const [dirty, setDirty] = useState(startDirty);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useState<'timeline' | 'bulk'>('timeline');
  const app = useContext(AppRouterContext)!;
  useViewParam({ current: { view, with: [] }, bulkAvailable: true, compareAvailable: false, apply: (next) => setView(next.view === 'bulk' ? 'bulk' : 'timeline'), settling: false, onStep: () => false });
  const guard = useLeaveGuard({
    dirty,
    save: async () => {
      const ok = await saved();
      if (ok) setDirty(false);
      return ok;
    },
    discard: () => {
      discarded();
      setDirty(false);
    },
    dialog: (question) => (
      <Dialog open onClose={question.keepEditing} title="Save changes?">
        <button type="button" onClick={question.keepEditing}>Keep editing</button>
        <button type="button" onClick={question.discard}>Discard</button>
        <button type="button" onClick={question.save}>{question.saving ? 'Saving' : 'Save'}</button>
      </Dialog>
    ),
  });
  return (
    <div className="v3">
      <a href="/roster" onClick={follow}>Roster</a>
      <a href="/roster" target="_blank" rel="noreferrer" onClick={follow}>New tab</a>
      <a href="/file.pdf" download onClick={follow}>Download</a>
      <a href="#main" onClick={follow}>Skip</a>
      <a href="mailto:a@example.org" onClick={follow}>Mail</a>
      <div contentEditable suppressContentEditableWarning>
        <a href="/roster" onClick={follow}>In text</a>
      </div>
      <button type="button" onClick={() => app.push('/roster')}>Push</button>
      <button type="button" onClick={() => app.replace('/runsheet?service=2')}>Replace</button>
      <button type="button" onClick={() => guard.ask(ran)}>Own action</button>
      <button type="button" onClick={() => setView('bulk')}>Table</button>
      <button type="button" onClick={() => setSheet(true)}>Sheet</button>
      <button type="button" onClick={() => setDirty(true)}>Type</button>
      <p>view {view}</p>
      <p>{dirty ? 'dirty' : 'clean'}</p>
      <Dialog open={sheet} onClose={() => setSheet(false)} title="A sheet">body</Dialog>
      {guard.dialog}
    </div>
  );
}

const show = (startDirty = true) =>
  render(
    <AppRouterContext.Provider value={guardRouter(router)}>
      <Screen startDirty={startDirty} />
    </AppRouterContext.Provider>,
  );

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const link = (name: string, init?: object) => fireEvent.click(screen.getByRole('link', { name }), init);
const question = () => screen.queryByRole('dialog', { name: 'Save changes?' });
const answer = async (name: string) => {
  press(name);
  await tick();
};
const go = async (delta: number) => {
  window.history.go(delta);
  await tick();
  await tick();
};
const address = () => window.location.pathname + window.location.search;

beforeEach(async () => {
  jest.clearAllMocks();
  window.scrollTo = jest.fn();
  saved.mockResolvedValue(true);
  window.history.pushState({}, '', '/services');
  window.history.pushState({}, '', '/services/1');
  await tick();
  early.mockClear();
});

describe('with nothing unsaved', () => {
  it('lets links, the router, Back and own actions through and adds no history entry', async () => {
    show(false);
    const length = window.history.length;
    link('Roster');
    press('Push');
    press('Own action');
    expect(followed).toHaveBeenCalledTimes(1);
    expect(pushed).toHaveBeenCalledWith('/roster', undefined);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(window.history.length).toBe(length);
    await go(-1);
    expect(address()).toBe('/services');
    expect(early).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
  });

  it('warns about closing the tab only while something is unsaved', async () => {
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    show(false);
    expect(closing()).toBe(false);
    press('Type');
    expect(closing()).toBe(true);
    press('Own action');
    await answer('Discard');
    expect(closing()).toBe(false);
    press('Type');
    expect(closing()).toBe(true);
  });
});

describe('links', () => {
  it('asks before following one, and Keep editing follows nothing', async () => {
    show();
    link('Roster');
    expect(question()).not.toBeNull();
    await answer('Keep editing');
    expect(followed).not.toHaveBeenCalled();
    expect(discarded).not.toHaveBeenCalled();
    expect(screen.getByText('dirty')).toBeInTheDocument();
  });

  it('follows the link after Discard, with the changes dropped first', async () => {
    show();
    followed.mockImplementationOnce(() => expect(discarded).toHaveBeenCalled());
    link('Roster');
    await answer('Discard');
    expect(followed).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
  });

  it('waits for the save before it follows', async () => {
    let finish: (ok: boolean) => void = () => {};
    saved.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    link('Roster');
    await answer('Save');
    expect(screen.getByRole('button', { name: 'Saving' })).toBeInTheDocument();
    expect(followed).not.toHaveBeenCalled();
    await act(async () => finish(true));
    await tick();
    expect(followed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['resolves false', () => saved.mockResolvedValue(false)],
    ['rejects', () => saved.mockRejectedValue(new Error('offline'))],
  ])('stays when the save %s', async (_, fail) => {
    fail();
    show();
    link('Roster');
    await answer('Save');
    expect(followed).not.toHaveBeenCalled();
    expect(question()).toBeNull();
    // And it still asks the next time.
    link('Roster');
    expect(question()).not.toBeNull();
  });

  it('does not ask for a new tab, a download, a jump on the page, a mail link or a link in typed text', () => {
    show();
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) link('Roster', modifier);
    link('New tab');
    link('Download');
    link('Skip');
    link('Mail');
    link('In text');
    expect(question()).toBeNull();
    expect(followed).toHaveBeenCalledTimes(9);
  });
});

describe('app navigation and own actions', () => {
  it('asks before router push and replace, and runs the same call after Discard', async () => {
    show();
    press('Push');
    expect(pushed).not.toHaveBeenCalled();
    await answer('Keep editing');
    press('Replace');
    expect(replaced).not.toHaveBeenCalled();
    await answer('Discard');
    expect(replaced).toHaveBeenCalledWith('/runsheet?service=2', undefined);
    expect(pushed).not.toHaveBeenCalled();
  });

  it('runs an own action only after the answer', async () => {
    show();
    press('Own action');
    expect(ran).not.toHaveBeenCalled();
    await answer('Save');
    expect(saved).toHaveBeenCalledTimes(1);
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it('asks before a change of view, keeping the old one until Discard', async () => {
    show();
    press('Table');
    await tick();
    expect(question()).not.toBeNull();
    expect(screen.getByText('view timeline')).toBeInTheDocument();
    expect(address()).toBe('/services/1');
    await answer('Discard');
    expect(screen.getByText('view bulk')).toBeInTheDocument();
    expect(address()).toBe('/services/1?view=bulk');
  });
});

describe('Back and Forward', () => {
  it('undoes a Back before anything else hears it, three times over', async () => {
    show();
    const length = window.history.length;
    for (let press = 0; press < 3; press += 1) {
      await go(-1);
      expect(address()).toBe('/services/1');
    }
    // Back asks, Back again answers Keep editing, Back asks again.
    expect(question()).not.toBeNull();
    await answer('Keep editing');
    expect(question()).toBeNull();
    expect(early).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);
    expect(screen.getByText('dirty')).toBeInTheDocument();
  });

  it('goes back after Discard', async () => {
    show();
    await go(-1);
    await answer('Discard');
    await tick();
    expect(address()).toBe('/services');
    expect(early).toHaveBeenCalledTimes(1);
  });

  it('asks before a Forward too, and goes there after a save', async () => {
    window.history.pushState({}, '', '/roster');
    await go(-1);
    show();
    await go(1);
    expect(address()).toBe('/services/1');
    expect(question()).not.toBeNull();
    await answer('Save');
    await tick();
    expect(address()).toBe('/roster');
  });

  it('goes back the same number of steps the person went', async () => {
    window.history.pushState({}, '', '/roster');
    show();
    await go(-2);
    expect(address()).toBe('/roster');
    await answer('Discard');
    await tick();
    expect(address()).toBe('/services');
  });

  it('closes an open sheet first, then asks at the next Back', async () => {
    show();
    press('Sheet');
    await tick();
    await go(-1);
    expect(screen.queryByRole('dialog', { name: 'A sheet' })).toBeNull();
    expect(question()).toBeNull();
    await go(-1);
    expect(question()).not.toBeNull();
  });

  it('gives the question itself no history entry, so Forward steps survive it', async () => {
    show();
    const length = window.history.length;
    const state = window.history.state;
    link('Roster');
    await tick();
    expect(window.history.length).toBe(length);
    expect(window.history.state).toEqual(state);
    expect((window.history.state as Record<string, unknown>)[OVERLAY_KEY]).toBeUndefined();
  });

  it('keeps a null state null, and numbers the rest one step apart', () => {
    window.history.replaceState({}, '', '/services/1');
    const first = (window.history.state as Record<string, number>)[STEP_KEY];
    window.history.pushState({ other: true }, '', '/services/2');
    expect(window.history.state).toEqual({ other: true, [STEP_KEY]: first + 1 });
  });
});

describe('staying, and more than one screen', () => {
  it('puts the scroll place back after Keep editing', async () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 });
    window.dispatchEvent(new Event('scroll'));
    show();
    link('Roster');
    await answer('Keep editing');
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 300);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('lets a closing sheet step back over its own entry, even when the address under it differs', async () => {
    show();
    press('Sheet');
    await tick();
    // As a screen that rewrites its address while a sheet is open does.
    window.history.replaceState(window.history.state, '', '/services/1?service=2');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'A sheet' })).getByRole('button', { name: 'Close' }));
    await tick();
    await tick();
    expect(question()).toBeNull();
    expect(address()).toBe('/services/1');
  });

  it('forgets the question when its screen goes away', () => {
    const view = show();
    link('Roster');
    expect(getPending()).not.toBeNull();
    view.unmount();
    expect(getPending()).toBeNull();
  });

  it('asks each screen that has unsaved changes, the last one first', async () => {
    function Dirty({ name }: { name: string }) {
      const [dirty, setDirty] = useState(true);
      const guard = useLeaveGuard({
        dirty,
        save: async () => true,
        discard: () => setDirty(false),
        dialog: (asked) => (
          <button type="button" onClick={asked.discard}>
            Discard {name}
          </button>
        ),
      });
      return <>{guard.dialog}</>;
    }
    render(
      <>
        <Dirty name="first" />
        <Dirty name="second" />
      </>,
    );
    act(() => askToLeave(ran));
    expect(screen.queryByRole('button', { name: 'Discard first' })).toBeNull();
    await answer('Discard second');
    expect(ran).not.toHaveBeenCalled();
    await answer('Discard first');
    expect(ran).toHaveBeenCalledTimes(1);
  });
});
