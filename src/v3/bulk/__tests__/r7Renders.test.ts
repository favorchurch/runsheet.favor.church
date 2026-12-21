import { R7_SCENES, buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every R7 target must have its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

describe('R7 renders (issue 351)', () => {
  it('names a reference capture and a fixture route for every scene at the three sizes', () => {
    const targets = buildR7Targets();
    expect(targets).toHaveLength(R7_SCENES.length * 3);
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
    expect(targets.filter((t) => t.scene === 'selected-cell').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-selected-cell', 'desktop-1440-selected-cell.png', 1440, 900],
      ['R7-selected-cell', 'tablet-820-selected-cell.png', 820, 1180],
      ['R7-selected-cell', 'phone-390-selected-cell.png', 390, 844],
    ]);
  });

  it('is the five scenes of the cell selection and editing slice', () => {
    expect([...R7_SCENES]).toEqual(['grid', 'selected-cell', 'text-editor', 'duration', 'baseline']);
  });
});
