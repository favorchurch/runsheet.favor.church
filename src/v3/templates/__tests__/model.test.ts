import { FIXTURE_TEMPLATES } from '@/v3/services/fixtures/data';
import { defaultLabel, deleteConsequence, replacedDefault, templateMeta, templateUpdated } from '../model';

describe('template view model', () => {
  it('describes a row: type, activity count, last update and default', () => {
    expect(templateMeta(FIXTURE_TEMPLATES[0], 2026)).toEqual([
      'Sunday',
      '18 activities',
      'updated 2 Dec',
      'Default for new Sunday services',
    ]);
    expect(templateMeta({ ...FIXTURE_TEMPLATES[0], activityCount: 1, isDefault: false, updated: null }, 2026)).toEqual([
      'Sunday',
      '1 activity',
    ]);
    expect(templateMeta({ ...FIXTURE_TEMPLATES[0], activityCount: null, type: 'events' }, 2027)).toEqual([
      'Events',
      'updated 2 Dec 2026',
      'Default for new Events',
    ]);
  });

  it('reads the date from Rock modified time text', () => {
    expect(templateUpdated('2026-12-02T10:11:00')).toBe('2026-12-02');
    expect(templateUpdated(null)).toBeNull();
    expect(templateUpdated('soon')).toBeNull();
  });

  it('labels the default checkbox and finds the default it replaces', () => {
    expect(defaultLabel('sunday', 'MNL')).toBe('Default for new Sunday services runsheets at Manila');
    expect(replacedDefault(FIXTURE_TEMPLATES, 'MNL', 'sunday')?.id).toBe(901);
    expect(replacedDefault(FIXTURE_TEMPLATES, 'MNL', 'sunday', 901)).toBeNull();
    expect(replacedDefault(FIXTURE_TEMPLATES, 'MNL', 'kids')).toBeNull();
  });

  it('says what deleting does, including the default case', () => {
    expect(deleteConsequence({ isDefault: false, type: 'sunday' })).toBe(
      'Services already created from it keep their runsheets. This cannot be undone here.',
    );
    expect(deleteConsequence({ isDefault: true, type: 'sunday' })).toBe(
      'Services already created from it keep their runsheets. It is the default for new Sunday services, so new ones will start from an empty runsheet until you choose another default. This cannot be undone here.',
    );
  });
});
