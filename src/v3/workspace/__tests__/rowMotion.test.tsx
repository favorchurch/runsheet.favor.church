/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FIXTURE_SONGS, fixtureActions, fixturePlan } from '../fixtures/data';
import { retime } from '../model';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';

/*
 * SPEC 14.2, 14.3 C6 and C12, 14.9: rows keep their identity. jsdom has no layout, so row positions
 * are faked from document order (100 px per row) and Element.animate records what would play.
 */

interface Played {
  target: HTMLElement;
  /** The inline z-index of the row just above the target when it played (a Duplicate's source). */
  sourceZ?: string;
  frames: Array<Record<string, unknown>>;
  options: KeyframeAnimationOptions;
}
let played: Played[] = [];

beforeEach(() => {
  played = [];
  (Element.prototype as unknown as { animate: unknown }).animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    played.push({ target: this, sourceZ: (this.previousElementSibling as HTMLElement | null)?.style?.zIndex, frames: frames as Array<Record<string, unknown>>, options });
    return { finished: Promise.resolve(), cancel: () => undefined };
  };
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = this.hasAttribute('data-flip')
      ? Array.from(this.parentElement!.querySelectorAll(':scope > [data-flip]')).indexOf(this) * 100
      : 0;
    return { top, bottom: top + 100, left: 0, right: 390, width: 390, height: 100, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
});

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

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

const plan = fixturePlan({ canEdit: true });
function ui(p = plan, extra: Partial<ServiceWorkspaceProps> = {}) {
  return <ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} flash={new Set()} plan={p} actions={spyActions(p)} {...extra} />;
}
const flow = () => screen.getByRole('list', { name: 'Service flow' });
const item = (title: string) =>
  Array.from(flow().querySelectorAll<HTMLElement>(':scope > li')).find((li) => li.querySelector('.v3-act-title')?.textContent === title) as HTMLElement;
/** A draft row's title is followed by its "Draft not saved" tag. */
const draftRow = (title: string) =>
  Array.from(flow().querySelectorAll<HTMLElement>(':scope > li')).find((li) => li.querySelector('.v3-act-title')?.textContent === `${title}Draft not saved`) as HTMLElement;
const starts = () => Array.from(flow().querySelectorAll('.v3-act-start')).map((el) => el.textContent);
const has = (frame: Record<string, unknown>, key: string) => key in frame;
const playedOn = (el: Element) => played.filter((p) => p.target === el);
const translates = () => played.filter((p) => p.frames.some((f) => has(f, 'translate') && String(f.translate) !== '0 0px'));

describe('expanding and collapsing (C6)', () => {
  it('slides the rows below, scales the body in from 96% and fades it in', () => {
    render(ui());
    fireEvent.click(item('Fast Songs').querySelector('.v3-act-h') as HTMLElement);
    const body = item('Fast Songs').querySelector('.v3-act-b') as HTMLElement;
    const on = playedOn(body);
    expect(on.some((p) => p.frames[0].scale === 0.96 && p.frames[1].scale === 1)).toBe(true);
    expect(on.some((p) => p.frames[0].opacity === 0 && p.frames[1].opacity === 1)).toBe(true);
  });

  it('plays nothing on the first render', () => {
    render(ui());
    expect(played).toEqual([]);
  });
});

describe('your own actions (C12)', () => {
  it('Delete: the row fades out at 96% in place as a ghost, the rows below close up, start times roll up', async () => {
    render(ui());
    const doomed = item('Runsheet Huddle');
    fireEvent.click(item('Runsheet Huddle').querySelector('.v3-act-h') as HTMLElement);
    await act(async () => {
      fireEvent.click(within(item('Runsheet Huddle')).getByRole('button', { name: 'More actions for Runsheet Huddle' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    });
    const ghost = played.find((p) => p.target.classList.contains('v3-ws-ghost') && p.frames[0].opacity === 1 && p.frames[1].opacity === 0);
    expect(ghost).toBeDefined();
    expect(playedOn(ghost!.target).some((p) => p.frames[1].scale === 0.96)).toBe(true);
    expect(doomed.closest('ul')?.classList.contains('v3-ws-ghost') || !doomed.isConnected).toBe(true);
    // The rows below moved up one row (100 px) from where they were.
    expect(translates().some((p) => p.frames[0].translate === '0 100px' && p.frames[1].translate === '0 0')).toBe(true);
    // Their start times rolled up 9 px and faded in, staggered 28 ms per row.
    const rolls = played.filter((p) => p.target.classList.contains('v3-act-start') && p.frames[0].translate === '0 9px');
    expect(rolls.length).toBeGreaterThan(2);
    expect(rolls.slice(0, 3).map((p) => p.options.delay)).toEqual([0, 28, 56]);
    expect(rolls.every((p) => p.options.delay! <= 280)).toBe(true);
  });

  it('Add below: the new row scales in from 96% and fades in; the rows below move down', async () => {
    render(ui());
    fireEvent.click(item('Fast Songs').querySelector('.v3-act-h') as HTMLElement);
    played = [];
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add below' }));
    });
    const fresh = draftRow('New activity');
    const on = playedOn(fresh);
    expect(on.some((p) => p.frames[0].scale === 0.96 && p.options.delay === 40)).toBe(true);
    expect(on.some((p) => p.frames[0].opacity === 0)).toBe(true);
    expect(translates().some((p) => p.frames[0].translate === '0 -100px')).toBe(true);
  });

  it('Duplicate: the copy slides out from under its source, which stays on top meanwhile', async () => {
    render(ui());
    fireEvent.click(item('Fast Songs').querySelector('.v3-act-h') as HTMLElement);
    played = [];
    const more = screen.getByRole('button', { name: 'More actions for Fast Songs' });
    fireEvent.click(more);
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    });
    const copies = [item('Fast Songs'), draftRow('Fast Songs')];
    expect(Array.from(flow().querySelectorAll(':scope > li')).filter((li) => copies.includes(li as HTMLElement))).toEqual(copies);
    const slideOut = playedOn(copies[1]).find((p) => p.frames[0].translate === '0 -100px');
    expect(slideOut).toBeDefined();
    // The source is above its copy while the copy comes out, and back to normal after.
    expect(slideOut!.sourceZ).toBe('1');
    await act(async () => undefined);
    expect(copies[0].style.zIndex).toBe('');
  });

  it('Move down: the two rows pass each other', async () => {
    render(ui());
    fireEvent.click(item('Fast Songs').querySelector('.v3-act-h') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Fast Songs' }));
    played = [];
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }));
    });
    const moved = translates().map((p) => p.frames[0].translate);
    expect(moved).toEqual(expect.arrayContaining(['0 100px', '0 -100px']));
  });
});

describe('what others change (14.9)', () => {
  const reordered = { ...plan, activities: [plan.activities[1], plan.activities[0], ...plan.activities.slice(2)] };
  const shorter = { ...plan, activities: retime(plan.activities.map((a, i) => (i === 0 ? { ...a, durationMinutes: 30 } : a)), plan.serviceStartMinutes) };

  const order = () => Array.from(flow().querySelectorAll('.v3-act-title')).map((el) => el.textContent);

  it('a remote reorder, insert or delete is applied and moves no row', () => {
    const { rerender } = render(ui());
    const first = order();
    played = [];
    rerender(ui(reordered));
    expect(order().slice(0, 2)).toEqual([first[1], first[0]]);
    expect(translates().filter((p) => !p.target.classList.contains('v3-act-start'))).toEqual([]);
    rerender(ui({ ...plan, activities: plan.activities.slice(1) }));
    expect(order()).toHaveLength(first.length - 1);
    expect(played.filter((p) => p.frames.some((f) => has(f, 'scale') || (f.opacity === 1 && p.frames[1]?.opacity === 0)))).toEqual([]);
    expect(document.querySelector('.v3-ws-ghost')).toBeNull();
  });

  it('a remote change that moves the campus time line (Earlier grows) stays as quiet as any other', () => {
    const live = {
      phase: 'running',
      readFirst: false,
      editing: false,
      setEditing: () => undefined,
      schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' },
      clock: { dateKey: '2026-12-13', minutes: 9 * 60 + 47 },
    } as unknown as ServiceWorkspaceProps['live'];
    const first = plan.activities[0];
    const longer = { ...plan, activities: retime([{ ...first, id: 999, title: 'Early arrival', titleText: 'Early arrival', durationMinutes: 5 }, ...plan.activities], plan.serviceStartMinutes) };
    const { rerender } = render(ui(plan, { live }));
    const before = order().length;
    played = [];
    rerender(ui(longer, { live }));
    expect(order().length).toBe(before + 1);
    // Rows are where they are at once: no spring, no scale-in, no ghost. Start times only fade.
    expect(translates().filter((p) => !p.target.classList.contains('v3-act-start'))).toEqual([]);
    expect(played.filter((p) => p.frames.some((f) => has(f, 'scale')))).toEqual([]);
    expect(played.filter((p) => p.target.classList.contains('v3-act-start') && p.frames.some((f) => has(f, 'translate')))).toEqual([]);
  });

  it('a start time someone else changed only fades (effects-slow), with no roll and no stagger', () => {
    const { rerender } = render(ui());
    const before = starts();
    played = [];
    rerender(ui(shorter));
    expect(starts()).not.toEqual(before);
    const times = played.filter((p) => p.target.classList.contains('v3-act-start'));
    expect(times.length).toBeGreaterThan(0);
    for (const p of times) {
      expect(p.frames.map((f) => f.opacity)).toEqual([0.3, 1]);
      expect(p.frames.some((f) => has(f, 'translate'))).toBe(false);
      expect(p.options.delay).toBe(0);
    }
  });

  it('a start time changed by your own edit (a local overlay, not a reload) rolls up and staggers', () => {
    const { rerender } = render(ui(plan, { overlay: (rows) => rows }));
    played = [];
    rerender(ui(plan, { overlay: (rows) => rows.map((r, i) => (i > 0 ? { ...r, plannedStartMinutes: r.plannedStartMinutes + 5 } : r)) }));
    const rolls = played.filter((p) => p.target.classList.contains('v3-act-start') && p.frames[0].translate === '0 9px');
    expect(rolls.length).toBeGreaterThan(2);
    expect(rolls.slice(0, 3).map((p) => p.options.delay)).toEqual([0, 28, 56]);
    expect(played.filter((p) => p.frames.some((f) => f.opacity === 0.3))).toEqual([]);
    // No row travelled for it.
    expect(translates().filter((p) => !p.target.classList.contains('v3-act-start'))).toEqual([]);
  });
});
