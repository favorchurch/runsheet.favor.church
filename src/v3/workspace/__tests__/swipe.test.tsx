/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ACT, FIXTURE_SONGS, fixtureActions, fixtureChanges, fixturePlan } from '../fixtures/data';
import { MotionProvider } from '@/v3/motion';
import { ActivityItem } from '../ActivityItem';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';

/*
 * SPEC 14.4 Activity swipe and 14.9 holding updates. Reduced motion is switched on so every release
 * lands at once (the spring is covered in the motion module); the gesture decisions are what is tested.
 */

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  jest.restoreAllMocks();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

function spyActions(plan: ReturnType<typeof fixturePlan>): WorkspaceActions {
  const base = fixtureActions(plan);
  return {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
}

function setup(props: Partial<ServiceWorkspaceProps> = {}) {
  const plan = props.plan ?? fixturePlan({ canEdit: true });
  const actions = 'actions' in props ? props.actions : plan.canEdit ? spyActions(plan) : undefined;
  const utils = render(
    <ServiceWorkspace
      {...HEADING}
      songs={FIXTURE_SONGS}
      offline={false}
      renderEditor={(activity, close) => (
        <button type="button" onClick={close}>
          Close editor for {activity.titleText}
        </button>
      )}
      {...props}
      plan={plan}
      actions={actions}
    />,
  );
  return { ...utils, plan, actions: actions as WorkspaceActions };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const item = (title: string) =>
  Array.from(flow().querySelectorAll<HTMLElement>(':scope > li')).find((li) => li.querySelector('.v3-act-title')?.textContent === title) as HTMLElement;
const slide = (title: string) => item(title).querySelector('.v3-ws-slide') as HTMLElement;
const headerButton = (title: string) => item(title).querySelector('.v3-act-h') as HTMLElement;
const actionButtons = (title: string) => Array.from(item(title).querySelectorAll<HTMLButtonElement>('.v3-ws-act-b'));
const action = (title: string, name: 'edit' | 'duplicate' | 'delete') => item(title).querySelector<HTMLButtonElement>(`[data-action="${name}"]`) as HTMLButtonElement;

let clock = 1000;
/** One pointer event, as the browser sends it (jsdom has no PointerEvent, so the fields are set by hand). */
function pointer(target: Element, type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', x: number, y = 100, kind = 'touch') {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: kind },
    isPrimary: { value: true },
    timeStamp: { value: clock },
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

/** A finger drag: down at x0, then moves to each x in turn, one every 20 ms, and lifts after waiting. */
function drag(target: Element, x0: number, xs: number[], { lift = true, wait = 200, y = 100, kind = 'touch' } = {}) {
  pointer(target, 'pointerdown', x0, y, kind);
  for (const x of xs) {
    clock += 20;
    pointer(target, 'pointermove', x, y, kind);
  }
  if (lift) {
    clock += wait;
    pointer(target, 'pointerup', xs[xs.length - 1] ?? x0, y, kind);
  }
}

const RENAMED_BASE = fixturePlan({ canEdit: true });
const RENAMED = (() => {
  const base = fixturePlan({ canEdit: true });
  return { ...base, activities: base.activities.map((a) => (a.id === ACT.mc2 ? { ...a, title: 'MC2 renamed', titleText: 'MC2 renamed' } : a)) };
})();
type Rerender = (ui: React.ReactElement) => void;
/** A reload from Rock that renames MC2: the proof that nothing is holding updates any more. */
function reload(rerender: Rerender, extra: Partial<ServiceWorkspaceProps> = {}) {
  rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={RENAMED} actions={spyActions(RENAMED)} {...extra} />);
}
const titlesNow = () => Array.from(flow().querySelectorAll('.v3-act-title')).map((el) => el.textContent);

/** A tap: the finger goes down and up without moving, then the click. */
function tap(target: Element) {
  pointer(target, 'pointerdown', 60);
  clock += 50;
  pointer(target, 'pointerup', 60);
  fireEvent.click(target);
}

describe('what a row offers', () => {
  it('has no action buttons in the page for viewers, volunteers or a plan with no actions', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    expect(document.querySelector('.v3-ws-act')).toBeNull();
  });

  it('has none for an editable plan that has no actions wired', () => {
    setup({ actions: undefined });
    expect(document.querySelector('.v3-ws-act')).toBeNull();
  });

  it('keeps Edit, Duplicate and Delete inert and out of the tab order until their side is open', () => {
    setup();
    const start = item('Fast Songs').querySelector('.v3-ws-act-start') as HTMLElement;
    const end = item('Fast Songs').querySelector('.v3-ws-act-end') as HTMLElement;
    expect(start).toHaveAttribute('inert');
    expect(end).toHaveAttribute('inert');
    expect(start).toHaveAttribute('aria-hidden', 'true');
    for (const button of actionButtons('Fast Songs')) expect(button).toHaveAttribute('tabindex', '-1');
    expect(screen.queryByRole('button', { name: 'Delete Fast Songs' })).not.toBeInTheDocument();
  });

  it('shows no Edit side without an editor, and a right swipe then does nothing and holds nothing', () => {
    const { rerender } = setup({ renderEditor: undefined, flash: new Set() });
    expect(action('Fast Songs', 'edit')).toBeNull();
    pointer(slide('Fast Songs'), 'pointerdown', 50);
    for (const x of [90, 130, 170]) pointer(slide('Fast Songs'), 'pointermove', x);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate || '').toBe('');
    // No pointerup has come: the press is over as far as updates are concerned.
    reload(rerender, { renderEditor: undefined });
    expect(titlesNow()).toContain('MC2 renamed');
  });
});

describe('the gesture', () => {
  it('preserves the identity inset for an initially open row and clears it when closed', () => {
    setup({ initial: { swiped: { id: ACT.fastSongs, side: 'end' } } });
    const row = slide('Fast Songs');
    expect(row.style.getPropertyValue('--swipe-reveal-end')).toBe('160px');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(row.style.getPropertyValue('--swipe-reveal-end')).toBe('0');
  });

  it('marks a row data-moved from the first dragged pixel until it is back at rest (377 hides buttons otherwise)', () => {
    setup();
    const row = slide('Fast Songs');
    expect(item('Fast Songs')).not.toHaveAttribute('data-moved');
    pointer(row, 'pointerdown', 300);
    for (const x of [280, 250, 200]) pointer(row, 'pointermove', x);
    expect(item('Fast Songs')).toHaveAttribute('data-moved');
    clock += 900;
    pointer(row, 'pointerup', 200);
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
    expect(item('Fast Songs')).toHaveAttribute('data-moved');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(item('Fast Songs')).not.toHaveAttribute('data-moved');
  });

  it('follows the finger exactly up to the action width, then at 22% of it (a left swipe)', () => {
    setup();
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 300);
    for (const x of [280, 250, 200]) pointer(row, 'pointermove', x);
    expect(row.style.translate).toBe('-100px 0');
    expect(row.style.getPropertyValue('--swipe-reveal-end')).toBe('100px');
    // 160 px of action width: 100 px of finger past it moves the row 22 px.
    for (const x of [140, 40]) pointer(row, 'pointermove', x);
    expect(row.style.translate).toBe('-' + (160 + 100 * 0.22) + 'px 0');
    // The buttons stretch with the gap.
    expect((item('Fast Songs').querySelector('.v3-ws-act-end') as HTMLElement).style.width).toBe((160 + 100 * 0.22) + 'px');
  });

  it('opens Edit on a right swipe past 45% of 88 px and Duplicate with Delete on a left swipe past 45% of 160 px', () => {
    setup();
    drag(slide('Fast Songs'), 50, [60, 80, 100]);
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'start');
    expect(slide('Fast Songs').style.translate).toBe('88px 0');
    expect(item('Fast Songs').querySelector('.v3-ws-act-start')).not.toHaveAttribute('inert');
    expect(action('Fast Songs', 'edit')).toHaveAttribute('tabindex', '0');
    drag(slide('MC1'), 300, [280, 240, 200]);
    expect(item('MC1')).toHaveAttribute('data-swipe', 'end');
    expect(slide('MC1').style.translate).toBe('-160px 0');
    expect(slide('MC1').style.getPropertyValue('--swipe-reveal-end')).toBe('160px');
  });

  it('closes a short slow pull, and lets a flick open a short one', () => {
    setup();
    drag(slide('Fast Songs'), 50, [60, 70, 80], { wait: 900 });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate || '').toBe('');
    // 30 px in 40 ms: 750 px/s, over the 350 px/s flick, so it opens although short of 45% of 88.
    drag(slide('Fast Songs'), 50, [65, 80], { wait: 5 });
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'start');
  });

  it('never runs an action on a full swipe: it only opens', () => {
    const { actions } = setup();
    drag(slide('Fast Songs'), 350, [300, 200, 100, 10, -40]);
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
    expect(actions.duplicateActivity).not.toHaveBeenCalled();
    expect(actions.deleteActivity).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is a scroll, not a swipe, when the finger travels more up than across', () => {
    const { rerender } = setup({ flash: new Set() });
    // Vertical travel past 10 px with little sideways travel settles it as a scroll.
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 50, 100);
    pointer(row, 'pointermove', 60, 125);
    pointer(row, 'pointermove', 150, 130);
    expect(row.style.translate || '').toBe('');
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    // The lock ended the press: updates are not held although no pointerup has come (touch-action hands a scroll to the browser).
    reload(rerender);
    expect(titlesNow()).toContain('MC2 renamed');
  });

  it('does not start on a text field, and holds nothing', () => {
    const { rerender } = setup({ flash: new Set() });
    fireEvent.click(headerButton('Fast Songs'));
    const body = item('Fast Songs').querySelector('.v3-act-b') as HTMLElement;
    const input = document.createElement('input');
    body.appendChild(input);
    drag(input, 300, [260, 200, 140], { lift: false });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate || '').toBe('');
    reload(rerender);
    expect(titlesNow()).toContain('MC2 renamed');
  });

  it('ignores a mouse at 900 and up, and follows one below', () => {
    setup();
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion') || query === '(min-width: 900px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    drag(slide('Fast Songs'), 300, [260, 200, 140], { kind: 'mouse' });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    window.matchMedia = ((query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    drag(slide('Fast Songs'), 300, [260, 200, 140], { kind: 'mouse' });
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
  });
});

describe('the open row', () => {
  const openFast = () => drag(slide('Fast Songs'), 300, [260, 200, 140]);

  it('keeps one row open at a time', () => {
    setup();
    openFast();
    drag(slide('MC1'), 300, [260, 200, 140]);
    expect(item('MC1')).toHaveAttribute('data-swipe', 'end');
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate || '').toBe('');
  });

  it('closes with the first tap on it, and that tap does not expand the activity', () => {
    setup();
    openFast();
    tap(headerButton('Fast Songs'));
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(headerButton('Fast Songs')).toHaveAttribute('aria-expanded', 'false');
    tap(headerButton('Fast Songs'));
    expect(headerButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
  });

  it('does not treat the tap that ends a swipe as a tap', () => {
    setup();
    openFast();
    // The browser sends a click after the pointer lifts; the swipe already took it.
    fireEvent.click(slide('Fast Songs').querySelector('.v3-act-h') as HTMLElement);
    expect(headerButton('Fast Songs')).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on a press anywhere else, on Escape, and on a scroll of more than 12 px', () => {
    setup();
    openFast();
    pointer(document.body, 'pointerdown', 10, 10);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');

    openFast();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');

    openFast();
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 12, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 13, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('closes on a swipe back', () => {
    setup();
    openFast();
    drag(slide('Fast Songs'), 140, [180, 240, 300]);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate || '').toBe('');
  });

  it('runs Duplicate as a draft row with its editor open, sending nothing, and closes', async () => {
    const { actions } = setup();
    openFast();
    await act(async () => {
      fireEvent.click(action('Fast Songs', 'duplicate'));
    });
    expect(actions.duplicateActivity).not.toHaveBeenCalled();
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(screen.getByRole('button', { name: 'Close editor for Fast Songs' })).toBeInTheDocument();
    const titles = Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent ?? '');
    expect(titles.filter((title) => title.startsWith('Fast Songs'))).toEqual(['Fast Songs', 'Fast SongsDraft not saved']);
    expect(screen.queryByText('"Fast Songs" duplicated.')).not.toBeInTheDocument();
  });

  it('runs Delete through its confirmation and its Undo toast', async () => {
    const { actions } = setup();
    openFast();
    fireEvent.click(action('Fast Songs', 'delete'));
    expect(actions.deleteActivity).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete activity' }));
    });
    expect(actions.deleteActivity).toHaveBeenCalledWith({ itemId: ACT.fastSongs, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Fast Songs', DURATION: '15' }) });
    // The toast's own Undo: the workspace bar has one too (issue 307).
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Undo' }).some((button) => button.closest('.v3-toast'))).toBe(true));
  });

  it('runs Edit through the editor', () => {
    setup();
    drag(slide('Fast Songs'), 50, [60, 80, 100]);
    fireEvent.click(action('Fast Songs', 'edit'));
    expect(screen.getByRole('button', { name: 'Close editor for Fast Songs' })).toBeInTheDocument();
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
  });
});

describe('nothing is applied under a finger or an open row (14.9)', () => {
  const plan = fixturePlan({ canEdit: true });
  const renamed = { ...plan, activities: plan.activities.map((a) => (a.id === ACT.mc2 ? { ...a, title: 'MC2 renamed', titleText: 'MC2 renamed' } : a)) };
  const titles = () => Array.from(flow().querySelectorAll('.v3-act-title')).map((el) => el.textContent);

  it('holds a remote reload while a row is open and applies it when the row closes', () => {
    const { rerender } = setup({ plan, flash: new Set() });
    drag(slide('Fast Songs'), 300, [260, 200, 140]);
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={renamed} actions={spyActions(renamed)} />);
    expect(titles()).toContain('MC2');
    expect(titles()).not.toContain('MC2 renamed');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(titles()).toContain('MC2 renamed');
  });

  it('holds a remote reload while a finger is down, before any lock', () => {
    const { rerender } = setup({ plan, flash: new Set() });
    pointer(slide('Fast Songs'), 'pointerdown', 300);
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={renamed} actions={spyActions(renamed)} />);
    expect(titles()).not.toContain('MC2 renamed');
    pointer(slide('Fast Songs'), 'pointerup', 300);
    expect(titles()).toContain('MC2 renamed');
  });

  it('holds change marks too, and applies them when the hold ends', () => {
    const { rerender } = setup({ plan });
    drag(slide('Fast Songs'), 300, [260, 200, 140]);
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} plan={plan} actions={spyActions(plan)} changes={fixtureChanges()} />);
    expect(screen.queryByText(/changes since you last opened/)).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText(/changes since you last opened/)).toBeInTheDocument();
  });

  it('holds editing marks too, and shows them when the hold ends', () => {
    const { rerender } = setup({ plan, flash: new Set() });
    drag(slide('Fast Songs'), 300, [260, 200, 140]);
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={plan} actions={spyActions(plan)} editing={{ [ACT.mc2]: 'Paolo Reyes' }} />);
    expect(screen.queryByText(/Paolo Reyes is editing/)).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText(/Paolo Reyes is editing/)).toBeInTheDocument();
  });

  it('applies a reload once the open row is no longer on the page (Bulk edit), not never', () => {
    const renderBulk = jest.fn(() => <StubGrid><table aria-label="grid" /></StubGrid>);
    const bulkProps = { renderBulk, layout: 'timeline' as const };
    const { rerender } = setup({ plan, flash: new Set(), ...bulkProps });
    drag(slide('Fast Songs'), 300, [260, 200, 140]);
    reload(rerender, { ...bulkProps, layout: 'bulk' });
    expect(renderBulk).toHaveBeenCalled();
    const rows = (renderBulk.mock.calls as unknown as Array<[Array<{ titleText: string }>]>).at(-1)![0];
    expect(rows.map((r) => r.titleText)).toContain('MC2 renamed');
  });
});

describe('a press that ends the row', () => {
  it('lets go of the hold when the pressed row is removed under the finger', () => {
    const onHold = jest.fn();
    const { unmount } = render(
      <MotionProvider>
        <ul>
          <ActivityItem
            flipKey="a1"
            label="Row"
            start="8:00 AM"
            duration="10 min"
            title="Row"
            expanded={false}
            onToggle={() => undefined}
            swipe={{ onDuplicate: () => undefined, onDelete: () => undefined, busy: false }}
            open={null}
            onOpenChange={() => undefined}
            onSwipeStart={() => undefined}
            onHold={onHold}
          />
        </ul>
      </MotionProvider>,
    );
    pointer(document.querySelector('.v3-ws-slide') as Element, 'pointerdown', 300);
    expect(onHold).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onHold).toHaveBeenLastCalledWith(false);
  });

  it('puts the row back and drops the gesture when its buttons go away mid-drag (editing ends)', () => {
    const { rerender } = setup({ plan: RENAMED_BASE, flash: new Set() });
    pointer(slide('Fast Songs'), 'pointerdown', 300);
    for (const x of [280, 240, 220]) pointer(slide('Fast Songs'), 'pointermove', x);
    expect(slide('Fast Songs').style.translate).toBe('-80px 0');
    const viewer = fixturePlan({ canEdit: false });
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={viewer} />);
    expect(slide('Fast Songs').style.translate || '').toBe('');
    // Moves that still arrive do not drag a row that has no buttons.
    pointer(slide('Fast Songs'), 'pointermove', 100);
    expect(slide('Fast Songs').style.translate || '').toBe('');
  });

  it('settles a row it caught mid-spring when the touch turns out to be a tap', () => {
    jest.useFakeTimers();
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    setup();
    drag(slide('Fast Songs'), 300, [200], { wait: 10 });
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
    // The spring has not moved yet. A finger lands on the row and lifts again: still open, and it finishes opening.
    pointer(slide('Fast Songs'), 'pointerdown', 100);
    pointer(slide('Fast Songs'), 'pointerup', 100);
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    expect(slide('Fast Songs').style.translate).toBe('-160px 0');
    jest.useRealTimers();
  });
});

describe('release decisions', () => {
  /** Moves at explicit times, so speed is under the test's control. */
  function timed(target: Element, x0: number, steps: Array<[x: number, t: number]>, liftAt: number) {
    // React reads a timestamp of 0 as "none", so the test clock starts at 1000.
    clock = 1000;
    pointer(target, 'pointerdown', x0);
    for (const [x, t] of steps) {
      clock = 1000 + t;
      pointer(target, 'pointermove', x);
    }
    clock = 1000 + liftAt;
    pointer(target, 'pointerup', steps[steps.length - 1][0]);
    clock = 1000;
  }

  it('opens a short left flick (25 px at 625 px/s) although it is short of 45%', () => {
    setup();
    timed(slide('MC1'), 300, [[288, 20], [275, 40]], 45);
    expect(item('MC1')).toHaveAttribute('data-swipe', 'end');
  });

  it('closes a row pulled past 45% that is moving back fast (over 250 px/s)', () => {
    setup();
    timed(slide('MC1'), 300, [[100, 200], [100, 400], [140, 420]], 425);
    expect(item('MC1')).not.toHaveAttribute('data-swipe');
    expect(slide('MC1').style.translate).toBe('');
  });

  it('keeps a row open that is moving back slowly (under 250 px/s)', () => {
    setup();
    timed(slide('MC1'), 300, [[100, 200], [100, 400], [104, 420]], 425);
    expect(item('MC1')).toHaveAttribute('data-swipe', 'end');
  });

  it('draws the lines at 45% of each side: 39 px closes and 40 px opens Edit (88), 71 closes and 73 opens the left side (160)', () => {
    setup();
    drag(slide('Fast Songs'), 50, [89], { wait: 900 });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    drag(slide('Fast Songs'), 50, [90], { wait: 900 });
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'start');
    drag(slide('MC1'), 300, [229], { wait: 900 });
    expect(item('MC1')).not.toHaveAttribute('data-swipe');
    drag(slide('MC1'), 300, [227], { wait: 900 });
    expect(item('MC1')).toHaveAttribute('data-swipe', 'end');
  });

  it('stretches Edit past its width at 22% of the finger on the right too', () => {
    setup();
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 50);
    for (const x of [100, 138, 238]) pointer(row, 'pointermove', x);
    // 188 px of travel: 88 + 100 * 0.22.
    expect(row.style.translate).toBe('110px 0');
    expect((item('Fast Songs').querySelector('.v3-ws-act-start') as HTMLElement).style.width).toBe('110px');
  });

  it('continues from where an open row is: 40 px back leaves it 120 px open, and pulling further open stays at rest', () => {
    setup();
    drag(slide('Fast Songs'), 300, [200], { wait: 900 });
    expect(slide('Fast Songs').style.translate).toBe('-160px 0');
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 140);
    pointer(row, 'pointermove', 180);
    expect(row.style.translate).toBe('-120px 0');
    pointer(row, 'pointermove', 100);
    expect(row.style.translate).toBe('-' + (160 + 40 * 0.22) + 'px 0');
    clock += 900;
    pointer(row, 'pointerup', 100);
    expect(row.style.translate).toBe('-160px 0');
  });

  it('does not expand the activity on the click that follows a swipe that ends closed', () => {
    setup();
    drag(slide('Fast Songs'), 50, [60, 70, 80], { wait: 900 });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    fireEvent.click(headerButton('Fast Songs'));
    expect(headerButton('Fast Songs')).toHaveAttribute('aria-expanded', 'false');
    tap(headerButton('Fast Songs'));
    expect(headerButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes the open row when a swipe starts on another one (the lock, not the press)', () => {
    setup();
    drag(slide('Fast Songs'), 300, [260, 200, 140]);
    const other = slide('MC1');
    // A press inside an open row's markup would not close it; the swipe start must.
    other.closest('li')!.setAttribute('data-swipe', 'end');
    pointer(other, 'pointerdown', 300);
    expect(item('Fast Songs')).toHaveAttribute('data-swipe', 'end');
    for (const x of [280, 240]) pointer(other, 'pointermove', x);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
  });
});
