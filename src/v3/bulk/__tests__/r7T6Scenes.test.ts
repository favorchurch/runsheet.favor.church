import { R7_REFERENCE_DIR, R7_T6_SCENES, buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

const EXPECTED_SCENES = [
  'song-search',
  'attach-link',
  'link-chip',
  'viewer',
  'empty-table',
  'long-content',
  'saving',
  'failed-save',
  'conflict',
] as const;

describe('R7 T6 scenes (songs, links, viewer and save states)', () => {
  it('registers all nine scenes in bulkFixtures and builds 27 reference targets across 1440, 820 and 390', () => {
    expect([...R7_T6_SCENES]).toEqual([...EXPECTED_SCENES]);
    const targets = buildR7Targets(R7_T6_SCENES);
    expect(targets).toHaveLength(EXPECTED_SCENES.length * 3);
    expect(R7_REFERENCE_DIR).toContain('351-bulk-edit/r7/evidence');
    for (const target of targets) {
      expect(bulkFixtures).toHaveProperty([target.routeId]);
    }
    expect(targets.filter((t) => t.scene === 'song-search').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-song-search', 'desktop-1440-song-search.png', 1440, 900],
      ['R7-song-search', 'tablet-820-song-search.png', 820, 1180],
      ['R7-song-search', 'phone-390-song-search.png', 390, 844],
    ]);
  });
});
