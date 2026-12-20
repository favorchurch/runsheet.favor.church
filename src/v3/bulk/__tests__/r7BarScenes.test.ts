import { buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

const BAR_SCENES = ['table-undo-redo', 'text-colour', 'highlight', 'live-service'] as const;

describe('R7 workspace bar scenes (issue 351 B1 to B5)', () => {
  it('has a fixture route for each of the four scenes, named as the reference captures are', () => {
    for (const scene of BAR_SCENES) expect(bulkFixtures).toHaveProperty(['R7-' + scene]);
    const targets = buildR7Targets(BAR_SCENES);
    expect(targets.filter((t) => t.scene === 'table-undo-redo').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-table-undo-redo', 'desktop-1440-table-undo-redo.png', 1440, 900],
      ['R7-table-undo-redo', 'tablet-820-table-undo-redo.png', 820, 1180],
      ['R7-table-undo-redo', 'phone-390-table-undo-redo.png', 390, 844],
    ]);
    expect(targets).toHaveLength(BAR_SCENES.length * 3);
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
  });
});
