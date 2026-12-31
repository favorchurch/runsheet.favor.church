/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useRef } from 'react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { MotionProvider, resolveToken } from '@/v3/motion';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { useActivityEditing, type UseActivityEditingOptions } from '../useActivityEditing';
import { useEditorMorph } from '../useEditorMorph';

configure({ asyncUtilTimeout: 4000 });
jest.mock('../styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const save = (request: FieldSaveRequest): Promise<SaveFieldResult> =>
  Promise.resolve({ status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: HISTORY });

function Harness({ initial }: { initial?: UseActivityEditingOptions['initial'] }) {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', initial, debounceMs: 10 });
  return <ServiceWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun 13 Dec · Manila" songs={FIXTURE_SONGS} actions={actions} {...editing} />;
}

interface Played {
  el: Element;
  keyframes: Array<Record<string, string | number>>;
  options: KeyframeAnimationOptions;
  cancel: jest.Mock;
  finish: () => void;
}

let played: Played[] = [];
const rect = (top: number, bottom: number, right = 390) => ({ top, bottom, left: 0, right, width: right, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
/** The row of Fast Songs sits at 540 to 626 (as in MG-34). Every row stacks 86 px apart in the list, so a new row has its own place. */
const ROW_TOP = 540;
let rowTop: (el: HTMLElement) => number;

function setViewport(width: number, height = 844) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true, writable: true });
}

function setReducedMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  played = [];
  rowTop = (el) => (el.dataset.flip === 'a6' ? ROW_TOP : 0);
  setViewport(390);
  setReducedMotion(false);
  HTMLElement.prototype.animate = function animate(this: HTMLElement, keyframes: Keyframe[], options?: number | KeyframeAnimationOptions) {
    let finish!: () => void;
    const finished = new Promise<Animation>((resolve) => {
      finish = () => resolve({} as Animation);
    });
    const entry: Played = { el: this, keyframes: keyframes as Played['keyframes'], options: options as KeyframeAnimationOptions, cancel: jest.fn(), finish };
    played.push(entry);
    return { finished, cancel: entry.cancel } as unknown as Animation;
  };
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLElement) {
    if (this.classList.contains('v3-ed')) return rect(0, 844);
    if (this.dataset.flip) {
      const top = rowTop(this);
      return rect(top, top + 86);
    }
    return rect(0, 0, 0);
  };
});

afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  delete (HTMLElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true });
});

const editor = () => screen.getByRole('region', { name: 'Edit activity' });
const section = () => document.querySelector('.v3-ed') as HTMLElement;
const flip = (id: number) => document.querySelector(`[data-flip="a${id}"]`) as HTMLElement;
const on = (el: Element | null) => played.filter((p) => p.el === el);
const props = (p: Played) => Object.keys(p.keyframes[0]).filter((key) => key !== 'offset' && key !== 'easing');
const withProp = (el: Element | null, prop: string) => on(el).filter((p) => props(p).includes(prop));
const SERMON = /^\d{1,2}:\d{2} [AP]M \d+ min Sermon/;
const FULL = 'inset(0px 0px 0px 0px round 0px)';
const settle = async () => {
  await act(async () => {
    played.forEach((p) => p.finish());
  });
};

describe('editor as the same object (SPEC 14.6)', () => {
  describe('under 600', () => {
    it('grows from the row by a 12 px rounded clip with a 70 ms content fade and no separate flying title', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      const clip = withProp(section(), 'clipPath');
      expect(clip).toHaveLength(1);
      expect(clip[0].keyframes.map((frame) => frame.clipPath)).toEqual(['inset(540px 0px 218px 0px round 12px)', FULL]);
      // The spatial token: a spring, so the duration is derived, not a short tween.
      expect(clip[0].options.duration).toBe(resolveToken('spatial', 'expressive')?.durationMs);
      const fade = withProp(section(), 'opacity');
      expect(fade).toHaveLength(1);
      expect(fade[0].keyframes.map((frame) => frame.opacity)).toEqual([0, 1]);
      expect(fade[0].options).toMatchObject({ duration: 70, easing: 'linear' });
      // One animated object: the title, the fields and the row are never animated on their own.
      expect(new Set(played.map((p) => p.el))).toEqual(new Set([section()]));
      expect(played.flatMap(props).filter((key) => key === 'translate' || key === 'transform')).toEqual([]);
    });

    it('collapses back into the row with a 110 ms fade, then closes and focuses the row', async () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      // The editor is still on screen while it goes, and takes no input.
      expect(editor()).toBeInTheDocument();
      expect(section()).toHaveAttribute('inert');
      const clip = withProp(section(), 'clipPath');
      expect(clip).toHaveLength(1);
      expect(clip[0].keyframes.map((frame) => frame.clipPath)).toEqual([FULL, 'inset(540px 0px 218px 0px round 12px)']);
      expect(clip[0].options).toMatchObject({ fill: 'forwards', duration: 200, easing: 'cubic-bezier(.3, 0, .8, .15)' });
      const fade = withProp(section(), 'opacity');
      expect(fade[0].keyframes.map((frame) => frame.opacity)).toEqual([1, 0]);
      expect(fade[0].options).toMatchObject({ duration: 110, fill: 'forwards' });

      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
      expect(within(document.querySelector('[data-flip="a6"]') as HTMLElement).getByRole('button', { expanded: false })).toHaveFocus();
    });

    it('leaves the timeline as it was: scroll position and expanded rows', async () => {
      const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      const scrollBy = jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      const scrollIntoView = jest.fn();
      HTMLElement.prototype.scrollIntoView = scrollIntoView;
      render(<Harness />);
      const scrollY = window.scrollY;
      const sermon = within(screen.getByRole('list', { name: 'Service flow' })).getByRole('button', { name: SERMON });
      fireEvent.click(sermon);
      expect(sermon).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
      expect(within(screen.getByRole('list', { name: 'Service flow' })).getByRole('button', { name: SERMON })).toHaveAttribute('aria-expanded', 'true');
      expect(scrollTo).not.toHaveBeenCalled();
      expect(scrollBy).not.toHaveBeenCalled();
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(window.scrollY).toBe(scrollY);
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      scrollTo.mockRestore();
      scrollBy.mockRestore();
    });

    it('closes once however many times it is told to', async () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      played = [];
      const cancel = within(editor()).getByRole('button', { name: 'Cancel' });
      fireEvent.click(cancel);
      const count = played.length;
      fireEvent.keyDown(editor(), { key: 'Escape' });
      fireEvent.click(document.querySelector('.v3-ed-scrim') as HTMLElement);
      expect(played).toHaveLength(count);
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    });

    it('closes after a cap when the animation never reports finished', () => {
      jest.useFakeTimers();
      try {
        render(<Harness initial={{ editingId: ACT.fastSongs }} />);
        fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
        expect(editor()).toBeInTheDocument();
        act(() => {
          jest.advanceTimersByTime(799);
        });
        expect(editor()).toBeInTheDocument();
        act(() => {
          jest.advanceTimersByTime(1);
        });
        expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
      } finally {
        jest.useRealTimers();
      }
    });

    it('collapses from where it is when closed during the way in, and stops the way in', async () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      const opening = [...played];
      const real = window.getComputedStyle;
      played = [];
      const cancel = within(editor()).getByRole('button', { name: 'Cancel' });
      const spy = jest.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) =>
        el.classList.contains('v3-ed') ? ({ clipPath: 'inset(100px 0px 300px 0px round 8px)', opacity: '0.4', translate: 'none' } as unknown as CSSStyleDeclaration) : real(el, pseudo),
      );
      try {
        fireEvent.click(cancel);
      } finally {
        spy.mockRestore();
      }
      expect(opening.length).toBeGreaterThan(0);
      for (const handle of opening) expect(handle.cancel).toHaveBeenCalled();
      expect(withProp(section(), 'clipPath')[0].keyframes[0].clipPath).toBe('inset(100px 0px 300px 0px round 8px)');
      expect(withProp(section(), 'opacity')[0].keyframes.map((frame) => frame.opacity)).toEqual([0.4, 0]);
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    });

    it('only fades when the row is off screen', async () => {
      rowTop = () => 5000;
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      expect(withProp(section(), 'clipPath')).toEqual([]);
      expect(withProp(section(), 'opacity')).toHaveLength(1);
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      expect(withProp(section(), 'clipPath')).toEqual([]);
      expect(withProp(section(), 'opacity')[0].keyframes.map((frame) => frame.opacity)).toEqual([1, 0]);
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    });

    it('grows a new activity from its new row', async () => {
      rowTop = (el) => (el.dataset.flip === 'a-1' ? 700 : 0);
      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
      await screen.findByRole('region', { name: /^(Edit|New) activity$/ });
      const clip = withProp(section(), 'clipPath');
      expect(clip).toHaveLength(1);
      expect(clip[0].keyframes[0].clipPath).toBe('inset(700px 0px 58px 0px round 12px)');
    });

    it('draws only a fade in reduced motion', async () => {
      setReducedMotion(true);
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      expect(played.flatMap(props).sort()).toEqual(['opacity']);
      expect(played[0].options).toMatchObject({ duration: 100, easing: 'linear' });
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      expect(played.flatMap(props)).toEqual(['opacity']);
      expect(played[0].options).toMatchObject({ duration: 100, fill: 'forwards' });
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    });
  });

  describe('600 to 1179', () => {
    beforeEach(() => setViewport(768, 1024));

    it('slides the panel in from the right while the scrim fades in, and holds the row', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      const slide = withProp(section(), 'translate');
      expect(slide).toHaveLength(1);
      expect(slide[0].keyframes.map((frame) => frame.translate)).toEqual(['100% 0', '0 0']);
      expect(slide[0].options.duration).toBe(resolveToken('spatial', 'expressive')?.durationMs);
      expect(withProp(section(), 'clipPath')).toEqual([]);
      const scrim = on(document.querySelector('.v3-ed-scrim'));
      expect(scrim).toHaveLength(1);
      expect(scrim[0].keyframes.map((frame) => frame.opacity)).toEqual([0, 1]);
      expect(scrim[0].options.duration).toBe(resolveToken('effects', 'expressive')?.durationMs);
      // The row is held by a state, not by an animated colour.
      expect(flip(ACT.fastSongs)).toHaveAttribute('data-held', 'true');
      expect(played.flatMap(props).filter((key) => /color|background|border/i.test(key))).toEqual([]);
    });

    it('slides out on the exit curve, then closes and lets go of the row', async () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      const slide = withProp(section(), 'translate');
      expect(slide[0].keyframes.map((frame) => frame.translate)).toEqual(['0 0', '105% 0']);
      expect(slide[0].options).toMatchObject({ duration: 200, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'forwards' });
      expect(on(document.querySelector('.v3-ed-scrim'))[0].keyframes.map((frame) => frame.opacity)).toEqual([1, 0]);
      expect(editor()).toBeInTheDocument();
      expect(flip(ACT.fastSongs)).toHaveAttribute('data-held', 'true');
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
      expect(flip(ACT.fastSongs)).not.toHaveAttribute('data-held');
    });

    it('fades only in reduced motion', async () => {
      setReducedMotion(true);
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      expect(withProp(section(), 'translate')).toEqual([]);
      expect(withProp(section(), 'opacity')).toHaveLength(1);
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      // The panel itself fades out (not only its scrim) and never slides.
      expect(withProp(section(), 'translate')).toEqual([]);
      const fade = withProp(section(), 'opacity');
      expect(fade).toHaveLength(1);
      expect(fade[0].keyframes.map((frame) => frame.opacity)).toEqual([1, 0]);
      expect(fade[0].options).toMatchObject({ fill: 'forwards', duration: 100 });
      expect(played.flatMap(props).every((key) => key === 'opacity')).toBe(true);
      await settle();
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    });
  });

  describe('1180 and up', () => {
    beforeEach(() => setViewport(1440, 900));

    it('replaces the context column with a 12 px rise and fade, the row held', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      const rise = withProp(section(), 'translate');
      expect(rise).toHaveLength(1);
      expect(rise[0].keyframes.map((frame) => frame.translate)).toEqual(['0 12px', '0 0']);
      expect(rise[0].options.duration).toBe(resolveToken('spatialFast', 'expressive')?.durationMs);
      expect(withProp(section(), 'opacity')[0].keyframes.map((frame) => frame.opacity)).toEqual([0, 1]);
      expect(withProp(section(), 'clipPath')).toEqual([]);
      expect(document.querySelector('.v3-ed-scrim')).toBeInTheDocument();
      expect(flip(ACT.fastSongs)).toHaveAttribute('data-held', 'true');
    });

    it('closes at once and fades the context column back in', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      played = [];
      fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
      const context = document.querySelector('.v3-ws-side');
      expect(context).toBeInTheDocument();
      expect(on(context)).toHaveLength(1);
      expect(on(context)[0].keyframes.map((frame) => frame.opacity)).toEqual([0, 1]);
      expect(flip(ACT.fastSongs)).not.toHaveAttribute('data-held');
    });

    it('only fades in reduced motion', () => {
      setReducedMotion(true);
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      expect(played.flatMap(props)).toEqual(['opacity']);
    });
  });

  describe('the row held beside a panel or column', () => {
    beforeEach(() => setViewport(1440, 900));

    it('moves to the next activity when the editor switches without closing', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      expect(flip(ACT.fastSongs)).toHaveAttribute('data-held', 'true');
      fireEvent.click(within(screen.getByRole('list', { name: 'Service flow' })).getByRole('button', { name: SERMON }));
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon');
      expect(flip(ACT.sermon)).toHaveAttribute('data-held', 'true');
      expect(flip(ACT.fastSongs)).not.toHaveAttribute('data-held');
    });

    it('is held again on a row the workspace rebuilt while the editor stayed open', async () => {
      render(<Harness initial={{ editingId: ACT.fastSongs }} />);
      const old = flip(ACT.fastSongs);
      const rebuilt = old.cloneNode(true) as HTMLElement;
      rebuilt.removeAttribute('data-held');
      old.replaceWith(rebuilt);
      fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Fast Songs!' } });
      await waitFor(() => expect(rebuilt).toHaveAttribute('data-held', 'true'));
    });
  });

  describe('leaving while the editor goes away', () => {
    function Probe({ finish, expose }: { finish: () => void; expose: (leave: () => void) => void }) {
      const section = useRef<HTMLElement>(null);
      const scrim = useRef<HTMLDivElement>(null);
      const morph = useEditorMorph({ sectionRef: section, scrimRef: scrim, activityId: ACT.fastSongs });
      expose(() => morph.leave(finish));
      return (
        <>
          <div ref={scrim} />
          <section ref={section} className="v3-ed" />
        </>
      );
    }
    const probe = (finish: () => void) => {
      let leave = () => undefined as void;
      const view = render(
        <MotionProvider>
          <Probe finish={finish} expose={(fn) => (leave = fn)} />
        </MotionProvider>,
      );
      return { ...view, leave: () => leave() };
    };

    it('calls finish once the way out has played', async () => {
      setViewport(768, 1024);
      const finish = jest.fn();
      const { leave } = probe(finish);
      leave();
      expect(finish).not.toHaveBeenCalled();
      await settle();
      expect(finish).toHaveBeenCalledTimes(1);
    });

    it('never calls finish after the editor is gone, by animation or by the cap', async () => {
      jest.useFakeTimers();
      try {
        setViewport(768, 1024);
        const finish = jest.fn();
        const { leave, unmount } = probe(finish);
        leave();
        unmount();
        await settle();
        act(() => {
          jest.advanceTimersByTime(2000);
        });
        expect(finish).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('gallery poses', () => {
    it('draws the column pose and clears every posed style when the editor goes', () => {
      setViewport(1440, 900);
      const { unmount } = render(<Harness initial={{ editingId: ACT.fastSongs, pose: { kind: 'grow', progress: 0.5, opacity: 0.5 } }} />);
      const posed = section();
      expect(posed.style.translate).toBe('0 6px');
      expect(posed.style.opacity).toBe('0.5');
      unmount();
      expect(posed.style.translate).toBe('');
      expect(posed.style.opacity).toBe('');
      expect(posed.style.clipPath).toBe('');
    });

    it('draws one frozen frame and plays nothing', () => {
      render(<Harness initial={{ editingId: ACT.fastSongs, pose: { kind: 'grow', progress: 0.5, opacity: 0.8 } }} />);
      expect(played).toEqual([]);
      expect(section().style.clipPath).toBe('inset(270px 0px 109px 0px round 6px)');
      expect(section().style.opacity).toBe('0.8');
    });

    it('draws the panel pose and its scrim at the same progress', () => {
      setViewport(768, 1024);
      render(<Harness initial={{ editingId: ACT.fastSongs, pose: { kind: 'grow', progress: 0.25, opacity: 1 } }} />);
      expect(section().style.translate).toBe('75% 0');
      expect((document.querySelector('.v3-ed-scrim') as HTMLElement).style.opacity).toBe('0.25');
    });
  });
});
