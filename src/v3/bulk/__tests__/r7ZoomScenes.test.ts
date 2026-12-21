import { R7_REFERENCE_DIR, buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';
import { ZOOM_STEPS, wheelSteps } from '../fixtures/r7Screens';
import { WHEEL_CAP, WHEEL_RATE } from '../zoom/zoomModel';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));
// The screens import stylesheets, which Jest cannot parse.
jest.mock('@/v3/live-edit/fixtures/screens', () => ({ R6Screen: () => null }));

const ZOOM_SCENES = ['200-zoom', '200-zoom-unpinned', 'fit-whole-table', 'zoomed-out'] as const;

describe('R7 zoom and Activity pin scenes (issue 351 Z1 to Z6)', () => {
  it('has a fixture route for each of the four scenes, named as the reference captures are', () => {
    for (const scene of ZOOM_SCENES) expect(bulkFixtures).toHaveProperty(['R7-' + scene]);
    const targets = buildR7Targets(ZOOM_SCENES);
    expect(targets).toHaveLength(ZOOM_SCENES.length * 3);
    expect(targets.filter((t) => t.scene === '200-zoom').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-200-zoom', 'desktop-1440-200-zoom.png', 1440, 900],
      ['R7-200-zoom', 'tablet-820-200-zoom.png', 820, 1180],
      ['R7-200-zoom', 'phone-390-200-zoom.png', 390, 844],
    ]);
    expect(R7_REFERENCE_DIR).toContain('351-bulk-edit/r7/evidence');
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
  });

  it('sets each scene up as the reference shows it: 200% pinned, 200% unpinned, the whole table, 80%', () => {
    expect(ZOOM_STEPS['200-zoom']).toEqual({ scale: 2, scrolled: true });
    expect(ZOOM_STEPS['200-zoom-unpinned']).toEqual({ scale: 2, unpin: true, scrolled: true });
    expect(ZOOM_STEPS['fit-whole-table']).toEqual({ scale: 'fit' });
    expect(ZOOM_STEPS['zoomed-out']).toEqual({ scale: 0.8, scrolled: true });
  });

  it('zooms with Ctrl+scroll steps a person could send, which land on the scale', () => {
    const landed = (steps: number[]) => steps.reduce((scale, step) => scale * Math.exp(-step * WHEEL_RATE), 1);
    for (const scale of [2, 0.8]) {
      const steps = wheelSteps(scale);
      expect(landed(steps)).toBeCloseTo(scale, 6);
      for (const step of steps) expect(Math.abs(step)).toBeLessThanOrEqual(WHEEL_CAP);
    }
    expect(wheelSteps(2).length).toBeGreaterThan(1);
    // The whole table: past the smallest scale, which the grid holds it at.
    expect(landed(wheelSteps('fit'))).toBeLessThan(0.05);
  });
});
