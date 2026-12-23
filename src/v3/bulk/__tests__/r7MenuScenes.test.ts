import { buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

const MENU_SCENES = ['cell-menu', 'row-actions', 'delete-confirm', 'drag-reorder'] as const;

describe('R7 cell menu and row action scenes (issue 351 M1 to M7, R1)', () => {
  it('has a fixture route for each of the four scenes, named as the reference captures are', () => {
    for (const scene of MENU_SCENES) expect(bulkFixtures).toHaveProperty(['R7-' + scene]);
    const targets = buildR7Targets(MENU_SCENES);
    expect(targets).toHaveLength(MENU_SCENES.length * 3);
    expect(targets.filter((t) => t.scene === 'delete-confirm').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-delete-confirm', 'desktop-1440-delete-confirm.png', 1440, 900],
      ['R7-delete-confirm', 'tablet-820-delete-confirm.png', 820, 1180],
      ['R7-delete-confirm', 'phone-390-delete-confirm.png', 390, 844],
    ]);
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
  });
});
