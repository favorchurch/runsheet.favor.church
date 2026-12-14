import { describe, expect, it } from '@jest/globals';
import { canAddSchedules, creatableServiceTypes, isCampusPlanner, plannerCampuses } from './servicePermissions';
import { editorOf, globalEditor, growEditor, viewerOf } from './testSessions';

describe('servicePermissions', () => {
  it('lets a campus runsheet editor add schedules for that campus only', () => {
    expect(canAddSchedules(editorOf('BNE'), 'BNE')).toBe(true);
    expect(canAddSchedules(editorOf('BNE'), 'BNE', 'kids')).toBe(true);
    expect(canAddSchedules(editorOf('BNE'), 'MNL')).toBe(false);
    expect(canAddSchedules(editorOf('BNE'), 'SEL', 'sunday')).toBe(false);
  });

  it('never lets viewers, Grow editors or an empty session add schedules', () => {
    expect(canAddSchedules(viewerOf('MNL'), 'MNL')).toBe(false);
    expect(canAddSchedules(growEditor, 'MNL')).toBe(false);
    expect(canAddSchedules(growEditor, 'MNL', 'grow')).toBe(false);
    expect(canAddSchedules(null, 'MNL')).toBe(false);
  });

  it('does not offer New schedule for Grow, even to a Manila planner', () => {
    expect(canAddSchedules(editorOf('MNL'), 'MNL', 'grow')).toBe(false);
  });

  it('requires explicit edit scope: global view alone is not enough', () => {
    const globalViewer = { rolesMap: { editor: ['1'] }, access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } };
    expect(isCampusPlanner(globalViewer, 'MNL')).toBe(false);
    expect(isCampusPlanner(globalEditor, 'SEL')).toBe(true);
  });

  it('shows Grow editors only the Grow type (F5)', () => {
    expect(creatableServiceTypes(growEditor, 'MNL')).toEqual(['grow']);
    expect(creatableServiceTypes(growEditor, 'BNE')).toEqual([]);
  });

  it('gives campus planners the four designed types, plus Grow in Manila', () => {
    expect(creatableServiceTypes(editorOf('BNE'), 'BNE')).toEqual(['sunday', 'youth', 'kids', 'events']);
    expect(creatableServiceTypes(editorOf('MNL'), 'MNL')).toEqual(['sunday', 'youth', 'kids', 'events', 'grow']);
    expect(creatableServiceTypes(viewerOf('MNL'), 'MNL')).toEqual([]);
  });

  it('lists the campuses a session can plan', () => {
    expect(plannerCampuses(editorOf('SEL'))).toEqual(['SEL']);
    expect(plannerCampuses(globalEditor)).toEqual(['MNL', 'BNE', 'SEL']);
    expect(plannerCampuses(growEditor)).toEqual(['MNL']);
    expect(plannerCampuses(viewerOf('MNL'))).toEqual([]);
  });
});
