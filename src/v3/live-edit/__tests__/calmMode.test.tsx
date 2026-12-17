/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { HINT_STORAGE_KEY, HINT_TIPS, resolveToken, type SpringTokenName } from '@/v3/motion';
import { type CampusClock } from '@/lib/runsheetLiveProgress';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { serviceWindow, type ServiceSchedule } from '../lifecycle';
import { useLiveService } from '../useLiveService';

configure({ asyncUtilTimeout: 5000 });
jest.mock('@/v3/editor/styles', () => ({}));

/*
 * Calm mode (SPEC 14.2) in the workspace of a running service: spatial springs at damping ratio 1 and
 * no first-use hint, for every role, editing on or off. These tests read what was actually asked of
 * element.animate and what the screen shows, so they fail if Calm resolves to the expressive springs
 * or a hint plays. Each has an upcoming-service control that must show the opposite.
 */

const TODAY = '2026-12-13';
const MANILA: ServiceSchedule = { dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' };
const at = (hour: number, minute: number): CampusClock => ({ dateKey: TODAY, minutes: hour * 60 + minute });
const RUNNING = at(9, 47);
const UPCOMING = at(7, 15);
const PERSON = 7;

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const save = (request: FieldSaveRequest): Promise<SaveFieldResult> =>
  Promise.resolve({ status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: HISTORY });

function Harness({ clock, canEdit = true }: { clock: CampusClock; canEdit?: boolean }) {
  const plan = useMemo(() => ({ ...fixturePlan({ canEdit, startMinutes: 480 }), channelId: 2291 }), [canEdit]);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const live = useLiveService({
    serviceId: 2291,
    canEdit,
    schedule: MANILA,
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock,
    frozenClock: true,
  });
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', debounceMs: 10 });
  return (
    <ServiceWorkspace
      plan={plan}
      title="Sunday Service"
      time="9:00 AM"
      date="Sun 13 Dec"
      sub="Manila · Main Auditorium"
      songs={FIXTURE_SONGS}
      offline={false}
      actions={actions}
      live={live}
      personId={PERSON}
      {...editing}
    />
  );
}

interface Played {
  el: Element;
  keyframes: Array<Record<string, string | number>>;
  options: KeyframeAnimationOptions;
  finish: () => void;
}

let played: Played[] = [];
const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 390, width: 390, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

function setViewport(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
  window.matchMedia = ((query: string) => ({
    matches: query === '(max-width: 899px)' ? width < 900 : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  played = [];
  window.localStorage.clear();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  HTMLElement.prototype.animate = function animate(this: HTMLElement, keyframes: Keyframe[], options?: number | KeyframeAnimationOptions) {
    let finish!: () => void;
    const finished = new Promise<Animation>((resolve) => {
      finish = () => resolve({} as Animation);
    });
    played.push({ el: this, keyframes: keyframes as Played['keyframes'], options: options as KeyframeAnimationOptions, finish });
    return { finished, cancel: jest.fn() } as unknown as Animation;
  };
  // A row on screen at 540 to 626 and the editor over the whole screen, as the morph reads them.
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLElement) {
    if (this.classList.contains('v3-ed')) return rect(0, 844);
    if (this.dataset.flip) return rect(540, 626);
    return rect(0, 0);
  };
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  delete (HTMLElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  delete (window as { matchMedia?: unknown }).matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true });
});

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const motion = () => document.querySelector('[data-motion]') as HTMLElement;
const editor = () => document.querySelector('.v3-ed') as HTMLElement;

/** Reading a running service, tap Edit, open the Sermon row and its Edit button: the editor opens. */
function openEditor(running: boolean) {
  if (running) fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const sermon = within(flow()).getByRole('button', { name: /^\d{1,2}:\d{2} [AP]M \d+ min Sermon/ });
  fireEvent.click(sermon);
  const row = sermon.closest('[data-flip]') as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
  expect(editor()).toBeInTheDocument();
}

/** The easing curve's samples, as the CSS linear() function lists them. */
const samples = (easing: unknown) => String(easing).slice('linear('.length, -1).split(',').map(Number);
const peak = (easing: unknown) => Math.max(...samples(easing));

/** The spatial spring animations played on the editor: what moves or grows, not its fades (effects are the same in every mode but reduced). */
function editorSprings() {
  return played.filter((entry) => entry.el === editor() && ('translate' in entry.keyframes[0] || 'clipPath' in entry.keyframes[0]));
}

describe('Calm resolves to the calm springs, not the expressive ones', () => {
  const calm = (name: SpringTokenName) => resolveToken(name, 'calm')!;
  const expressive = (name: SpringTokenName) => resolveToken(name, 'expressive')!;

  it('has calm springs that differ from the expressive ones and never overshoot', () => {
    for (const name of ['spatial', 'spatialFast'] as const) {
      expect(calm(name).easing).not.toBe(expressive(name).easing);
      expect(peak(calm(name).easing)).toBeLessThanOrEqual(1);
      expect(peak(expressive(name).easing)).toBeGreaterThan(1);
    }
  });

  it.each([
    ['a phone, the editor grows out of its row', 390, 'spatial'],
    ['a tablet, the editor panel slides in', 768, 'spatial'],
    ['a desktop, the editor rises into the context column', 1280, 'spatialFast'],
  ] as const)('opening the editor in a running service on %s uses the calm %s spring', (_label, width, token) => {
    setViewport(width);
    render(<Harness clock={RUNNING} />);
    expect(motion()).toHaveAttribute('data-motion', 'calm');
    openEditor(true);
    const springs = editorSprings();
    expect(springs.length).toBeGreaterThan(0);
    for (const entry of springs) {
      expect(entry.options.easing).toBe(calm(token).easing);
      expect(entry.options.duration).toBe(calm(token).durationMs);
      expect(peak(entry.options.easing)).toBeLessThanOrEqual(1);
    }
  });

  it('opens the editor of an upcoming service on the expressive spring, so the check above can tell them apart', () => {
    setViewport(390);
    render(<Harness clock={UPCOMING} />);
    expect(motion()).toHaveAttribute('data-motion', 'expressive');
    openEditor(false);
    const springs = editorSprings();
    expect(springs.length).toBeGreaterThan(0);
    for (const entry of springs) {
      expect(entry.options.easing).toBe(expressive('spatial').easing);
      expect(peak(entry.options.easing)).toBeGreaterThan(1);
    }
  });

  it('closes the editor of a running service without overshoot as well', () => {
    setViewport(390);
    render(<Harness clock={RUNNING} />);
    openEditor(true);
    played = [];
    fireEvent.click(within(editor()).getByRole('button', { name: 'Done' }));
    const clip = played.filter((entry) => entry.el === editor() && 'clipPath' in entry.keyframes[0]);
    expect(clip).toHaveLength(1);
    // The way out is the exit curve, which is not a spring in either mode.
    expect(clip[0].options.easing).toBe(resolveToken('exit', 'calm')!.easing);
    expect(played.filter((entry) => String(entry.options.easing).startsWith('linear(')).every((entry) => peak(entry.options.easing) <= 1)).toBe(true);
  });

  it('is calm for a volunteer and a viewer too, who have no editor to open', () => {
    setViewport(390);
    render(<Harness clock={RUNNING} canEdit={false} />);
    expect(motion()).toHaveAttribute('data-motion', 'calm');
    expect(editor()).toBeNull();
  });
});

describe('no first-use hint plays during a running service', () => {
  const tip = () => screen.queryByText(HINT_TIPS.activities);
  const storedHints = () => window.localStorage.getItem(`${HINT_STORAGE_KEY}:${PERSON}`);

  beforeEach(() => {
    jest.useFakeTimers();
    setViewport(390);
  });

  const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

  it('shows no tip, opens no row and keeps the person\'s one showing for later', () => {
    render(<Harness clock={RUNNING} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    wait(5000);
    expect(tip()).not.toBeInTheDocument();
    expect(document.querySelector('[data-swipe]')).toBeNull();
    expect(storedHints()).toBeNull();
  });

  it('plays the hint for the same planner on an upcoming service, so the absence above means something', () => {
    render(<Harness clock={UPCOMING} />);
    wait(5000);
    expect(tip()).toBeInTheDocument();
    expect(storedHints()).toContain('activities');
  });
});
