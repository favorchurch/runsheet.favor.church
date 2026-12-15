/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { resolveToken } from '@/v3/motion';
import { installAnimate, setMotionMode, setViewport } from '../__fixtures__/animateHarness';
import { Menu, type MenuProps } from '../Menu';

let harness: ReturnType<typeof installAnimate>;

beforeEach(() => {
  harness = installAnimate();
  setViewport(390);
  setMotionMode('expressive');
});

afterEach(() => {
  harness.restore();
  setMotionMode(undefined);
});

const items = [
  { id: 'a', label: 'All' },
  { id: 'b', label: 'Lighting' },
  { id: 'c', label: 'Camera' },
];

function setup(props: Partial<MenuProps> = {}) {
  render(<Menu label="View: All" trigger="View" items={items} selectable {...props} />);
  return screen.getByRole('button', { name: 'View: All' });
}

describe('popover motion (C10)', () => {
  it('scales from 94% and fades once over 90 ms, on the popover alone with no item stagger', () => {
    fireEvent.click(setup());
    const menu = screen.getByRole('menu');
    const fast = resolveToken('spatialFast', 'expressive')!;
    expect(harness.played.map((entry) => entry.el)).toEqual([menu, menu]);
    const [scale, fade] = harness.played;
    expect(scale.keyframes).toEqual([{ scale: 0.94 }, { scale: 1 }]);
    expect(scale.options).toMatchObject({ duration: fast.durationMs, easing: fast.easing });
    expect(fade.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(fade.options).toMatchObject({ duration: 90, easing: 'linear' });
    for (const option of screen.getAllByRole('menuitemradio')) expect(harness.on('.v3-opt')).not.toContainEqual(expect.objectContaining({ el: option }));
  });

  it.each([
    ['end', 'top right'],
    ['start', 'top left'],
    ['up', 'bottom center'],
  ] as const)('grows from the corner nearest its button for placement %s', (placement, origin) => {
    fireEvent.click(setup({ placement }));
    expect(screen.getByRole('menu').style.transformOrigin).toBe(origin);
  });

  it('reduced motion fades once and does not scale', () => {
    setMotionMode('reduced');
    fireEvent.click(setup());
    expect(harness.played.map((entry) => entry.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(harness.played[0].options).toMatchObject({ duration: 100, easing: 'linear' });
  });

  it('leaves as an unreachable copy that scales to 94% and fades, then is removed', async () => {
    const trigger = setup();
    fireEvent.click(trigger);
    harness.played.length = 0;
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    const ghost = document.querySelector<HTMLElement>('.v3-pop[inert]')!;
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    expect(ghost.querySelector('[id]')).toBeNull();
    expect(ghost).not.toHaveAttribute('role');
    expect(harness.played.map((entry) => entry.keyframes)).toEqual([[{ scale: 1 }, { scale: 0.94 }], [{ opacity: 1 }, { opacity: 0 }]]);
    expect(harness.played[1].options.duration).toBe(resolveToken('effectsFast', 'expressive')!.durationMs);
    await act(async () => harness.finishAll());
    expect(document.querySelector('.v3-pop')).toBeNull();
  });

  it('leaves nothing behind when the browser cannot animate', () => {
    harness.restore();
    const trigger = setup();
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(document.querySelector('.v3-pop')).toBeNull();
  });

  it('a menu that never opened plays nothing', () => {
    setup();
    expect(harness.played).toHaveLength(0);
  });

  it('choosing an item still selects it and returns focus to the trigger', () => {
    const onSelect = jest.fn();
    const trigger = setup({ items: [{ id: 'a', label: 'All', onSelect }] });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'All' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
  });
});
