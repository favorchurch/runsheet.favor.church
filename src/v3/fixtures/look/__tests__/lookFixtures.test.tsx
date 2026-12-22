/**
 * @jest-environment jsdom
 */
import { render } from '@testing-library/react';
import { LOOK_KEY, lookStamp } from '@/v3/type-controls/look';
import { lookFixtureLooks, lookFixtures } from '..';
import { withLook } from '../withLook';

const look = () => document.documentElement.getAttribute('data-look');
const Probe = () => <p>screen</p>;

beforeEach(() => {
  document.documentElement.removeAttribute('data-look');
  window.localStorage.clear();
});

describe('look fixtures end in the look they name (issues 302 and 307)', () => {
  it('lists every fixture with its look: Classic for R30x-classic-*, Green for R30x-green-*', () => {
    expect(lookFixtureLooks).toEqual({
      'R302-green-aa-sheet': 'green',
      'R302-classic-aa-sheet-with-the-look-row-timeline': 'classic',
      'R302-classic-home': 'classic',
      'R302-classic-services-list': 'classic',
      'R302-classic-roster': 'classic',
      'R302-classic-roster-leader-team-grid': 'classic',
      'R302-classic-sign-in': 'classic',
      'R302-classic-timeline': 'classic',
      'R307-classic-timeline-toggles': 'classic',
    });
    expect(Object.keys(lookFixtures)).toEqual(Object.keys(lookFixtureLooks));
    for (const [id, expected] of Object.entries(lookFixtureLooks)) expect(id).toMatch(new RegExp(`^R30[27]-${expected}-`));
  });

  it.each([
    ['classic', 'green'],
    ['classic', 'classic'],
    ['classic', undefined],
    ['green', 'classic'],
    ['green', 'green'],
    ['green', undefined],
  ] as const)('a %s fixture shows %s when the device saved %s, with nothing saved by it', (fixtureLook, saved) => {
    if (saved) window.localStorage.setItem(LOOK_KEY, saved);
    if (saved === 'classic') document.documentElement.setAttribute('data-look', 'classic');
    const Fixture = withLook(fixtureLook, Probe);
    const { unmount } = render(<Fixture />);
    expect(look()).toBe(fixtureLook === 'classic' ? 'classic' : null);
    expect(window.localStorage.getItem(LOOK_KEY)).toBe(saved ?? null);
    unmount();
    expect(look()).toBe(saved === 'classic' ? 'classic' : null);
  });

  it('also ships an inline script, so the first paint is in the look before any lazy chunk loads', () => {
    const Fixture = withLook('classic', Probe);
    const { container } = render(<Fixture />);
    const script = container.querySelector('script');
    expect(script?.innerHTML).toBe(lookStamp('classic'));
    document.documentElement.removeAttribute('data-look');
    new Function(script!.innerHTML)();
    expect(look()).toBe('classic');
    new Function(lookStamp('green'))();
    expect(look()).toBeNull();
  });
});
