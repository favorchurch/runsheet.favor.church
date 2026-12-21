import { existsSync } from 'fs';
import { R7_REFERENCE_DIR, buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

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
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
  });

  it('has every reference capture on disk at the three sizes', () => {
    if (!existsSync(R7_REFERENCE_DIR)) return;
    for (const target of buildR7Targets(ZOOM_SCENES)) expect(existsSync(R7_REFERENCE_DIR + '/' + target.refFile)).toBe(true);
  });
});
