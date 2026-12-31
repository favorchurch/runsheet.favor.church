import { computePlanPlatformRoles } from './platformRoles';
import type { PlanActivity } from './types';

const row = (title: string, names: string[], extra: Partial<PlanActivity> = {}) =>
  ({ title, titleText: title, detail: '', people: [{ key: 'PLATFORM', label: 'Platform', names }], ...extra }) as PlanActivity;
const preacher = (rows: PlanActivity[]) => computePlanPlatformRoles(rows, (html) => html).find((role) => role.label === 'Preacher')!.value;

describe('platform roles and section headings (runsheet 255)', () => {
  it('reads the activity, not the heading above it with the same title', () => {
    expect(preacher([row('Sermon', ['Heading Person'], { section: { kind: 'none' } }), row('Sermon', ['Noel Aquino'])])).toBe('Noel Aquino');
  });

  it('reads nothing from a heading when no activity matches', () => {
    expect(preacher([row('Sermon', ['Heading Person'], { section: { kind: 'none' } }), row('MC2', ['Migs Fernandez'])])).toBe('');
  });
});
