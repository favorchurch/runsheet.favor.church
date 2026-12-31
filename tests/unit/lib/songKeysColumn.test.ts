import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { HIDDEN_ATTRIBUTE_KEYS } from '@/constants/runsheetColumns';
import { sectionDetails } from '@/v3/sections/fixtures/rows';

it('hides SONGKEYS from channel attributes and plan columns', () => {
  const details = sectionDetails('sections');
  const withKey = { ...details, columns: [...details.columns, { id: 99999, key: 'SONGKEYS', name: 'Song keys' }] };
  const build = (value: typeof details) => buildServicePlan({ details: value, canEdit: true, roster: null });
  expect(HIDDEN_ATTRIBUTE_KEYS).toContain('SONGKEYS');
  expect(build(withKey).columns).toEqual(build(details).columns);
});
