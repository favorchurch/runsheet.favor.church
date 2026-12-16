/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { resolveToken } from '@/v3/motion';
import { installAnimate, setMotionMode } from '@/v3/ui/__fixtures__/animateHarness';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen } from '../RosterScreen';

function renderRoster() {
  render(
    <RosterScreen today={FIXTURE_TODAY} data={{ state: 'ready', assignments: volunteerAssignments() }} respond={fixtureRespond} online />,
  );
}

const gridFades = (harness: ReturnType<typeof installAnimate>) => harness.played.filter((p) => p.el.classList.contains('v3-cal'));

afterEach(() => setMotionMode(undefined));

describe('C14: the month grid fades in when the arrows change the month', () => {
  it('fades the grid on the effects token with no travel, and not when it first appears', () => {
    setMotionMode('expressive');
    const harness = installAnimate();
    try {
      renderRoster();
      expect(gridFades(harness)).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
      const [fade] = gridFades(harness);
      expect(gridFades(harness)).toHaveLength(1);
      expect(fade.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
      expect(fade.options.duration).toBe(resolveToken('effects', 'expressive')?.durationMs);
      fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(gridFades(harness)).toHaveLength(2);
    } finally {
      harness.restore();
    }
  });

  it('is instant in reduced motion', () => {
    setMotionMode('reduced');
    const harness = installAnimate();
    try {
      renderRoster();
      fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
      expect(screen.getByText('January 2027', { selector: '.v3-month-t' })).toBeInTheDocument();
      expect(gridFades(harness)).toHaveLength(0);
    } finally {
      harness.restore();
    }
  });
});
