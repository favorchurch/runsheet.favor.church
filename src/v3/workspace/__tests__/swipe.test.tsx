/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ACT, FIXTURE_SONGS, fixtureActions, fixtureChanges, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';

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

let clock = 0;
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

  it('shows no Edit side without an editor, and a right swipe then does nothing', () => {
    setup({ renderEditor: undefined });
    expect(action('Fast Songs', 'edit')).toBeNull();
    drag(slide('Fast Songs'), 50, [90, 130, 170]);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate).toBe('');
  });
});

describe('the gesture', () => {
  it('follows the finger exactly up to the action width, then at 22% of it (a left swipe)', () => {
    setup();
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 300);
    for (const x of [280, 250, 200]) pointer(row, 'pointermove', x);
    expect(row.style.translate).toBe('-100px 0');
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
  });

  it('closes a short slow pull, and lets a flick open a short one', () => {
    setup();
    drag(slide('Fast Songs'), 50, [60, 70, 80], { wait: 900 });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate).toBe('');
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
    setup();
    // Vertical travel past 10 px with little sideways travel settles it as a scroll.
    const row = slide('Fast Songs');
    pointer(row, 'pointerdown', 50, 100);
    pointer(row, 'pointermove', 60, 125);
    pointer(row, 'pointermove', 150, 130);
    pointer(row, 'pointerup', 150, 130);
    expect(row.style.translate).toBe('');
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
  });

  it('does not start on a text field', () => {
    setup();
    fireEvent.click(headerButton('Fast Songs'));
    const body = item('Fast Songs').querySelector('.v3-act-b') as HTMLElement;
    const input = document.createElement('input');
    body.appendChild(input);
    drag(input, 300, [260, 200, 140]);
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(slide('Fast Songs').style.translate).toBe('');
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
    expect(slide('Fast Songs').style.translate).toBe('');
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
    expect(slide('Fast Songs').style.translate).toBe('');
  });

  it('runs Duplicate through the existing path and closes', async () => {
    const { actions } = setup();
    openFast();
    await act(async () => {
      fireEvent.click(action('Fast Songs', 'duplicate'));
    });
    expect(actions.duplicateActivity).toHaveBeenCalledWith({ itemId: ACT.fastSongs });
    expect(item('Fast Songs')).not.toHaveAttribute('data-swipe');
    expect(await screen.findByText('"Fast Songs" duplicated.')).toBeInTheDocument();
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
    expect(actions.deleteActivity).toHaveBeenCalledWith({ itemId: ACT.fastSongs });
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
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

  it('does not strand the hold when the pressed row goes away', () => {
    const { rerender } = setup({ plan, flash: new Set() });
    pointer(slide('Fast Songs'), 'pointerdown', 300);
    const without = { ...plan, activities: plan.activities.filter((a) => a.id !== ACT.fastSongs) };
    // Local state still holds the row; reload with a plan that lacks it after the finger lifts elsewhere.
    pointer(slide('Fast Songs'), 'pointercancel', 300);
    rerender(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={without} actions={spyActions(without)} />);
    expect(titles()).not.toContain('Fast Songs');
  });
});
