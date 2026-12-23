import { buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';
import { PEOPLE_SCENES, seedPeople } from '../fixtures/peopleScenes';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

describe('R7 People scenes (issue 351 P1 to P5)', () => {
  it('has a fixture route for each of the five scenes, named as the reference captures are', () => {
    expect([...PEOPLE_SCENES]).toEqual(['people-editor', 'people-loading', 'people-no-results', 'people-error', 'people-offline']);
    for (const scene of PEOPLE_SCENES) expect(bulkFixtures).toHaveProperty(['R7-' + scene]);
    const targets = buildR7Targets(PEOPLE_SCENES);
    expect(targets).toHaveLength(PEOPLE_SCENES.length * 3);
    expect(targets.filter((t) => t.scene === 'people-editor').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-people-editor', 'desktop-1440-people-editor.png', 1440, 900],
      ['R7-people-editor', 'tablet-820-people-editor.png', 820, 1180],
      ['R7-people-editor', 'phone-390-people-editor.png', 390, 844],
    ]);
    for (const target of targets) expect(bulkFixtures).toHaveProperty([target.routeId]);
  });

  it('seeds the first activity with Mara Santos and Liza Ramos as a guest, as the plan would hold them, and no other row', () => {
    const rows = fixturePlan({ canEdit: true }).activities;
    const seeded = seedPeople(rows);
    expect(seeded[0].fields.PLATFORM).toBe('Mara Santos, Liza Ramos (guest)');
    expect(seeded[0].people[0].names).toEqual(['Mara Santos', 'Liza Ramos']);
    expect(seeded.slice(1)).toEqual(rows.slice(1));
    expect(rows[0].fields).toEqual({});
  });
});
