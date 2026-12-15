/**
 * @jest-environment jsdom
 */
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { holdAnimationsAt } from '../fixtures/hold';
import { uiFixtures } from '../fixtures';
import { POPOVER_OPENING_MS } from '../fixtures/holdTimes';
import { POPOVER_FADE_MS } from '../uiMotion';

function fakeAnimation(target: Element | null) {
  return { effect: { target }, pause: jest.fn(), currentTime: 0 } as unknown as Animation & { pause: jest.Mock };
}

describe('overlay motion fixtures', () => {
  it('serves MG-37 and MG-38 from the registry', () => {
    expect(Object.keys(uiFixtures).sort()).toEqual(['MG-37', 'MG-38']);
    for (const [id, screen] of Object.entries(uiFixtures)) expect(fixtureRegistry[id]).toBe(screen);
  });

  it('holds the View popover once its linear fade has finished, so it is opaque over the timeline (MG-38)', () => {
    expect(POPOVER_OPENING_MS).toBeGreaterThanOrEqual(POPOVER_FADE_MS);
    expect(POPOVER_OPENING_MS).toBeLessThanOrEqual(POPOVER_FADE_MS);
  });

  it('holds only the animations on the overlay at the chosen time', () => {
    const sheet = document.createElement('div');
    const page = document.createElement('div');
    const onSheet = [fakeAnimation(sheet), fakeAnimation(sheet)];
    const onPage = fakeAnimation(page);
    const orphan = fakeAnimation(null);
    const held = holdAnimationsAt([sheet], 60, { getAnimations: () => [...onSheet, onPage, orphan] });
    expect(held).toBe(2);
    for (const animation of onSheet) {
      expect(animation.pause).toHaveBeenCalledTimes(1);
      expect(animation.currentTime).toBe(60);
    }
    expect(onPage.pause).not.toHaveBeenCalled();
    expect(orphan.pause).not.toHaveBeenCalled();
  });

  it('holds nothing when the overlay has no animation yet', () => {
    expect(holdAnimationsAt([document.createElement('div')], 60, { getAnimations: () => [] })).toBe(0);
  });
});
