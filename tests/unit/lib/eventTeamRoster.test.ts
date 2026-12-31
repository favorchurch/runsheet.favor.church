import { computePlatformRoles } from '@/lib/eventTeamRoster';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';

const columns = [{ key: 'PLATFORM', name: 'Platform' }] as DynamicAttributeColumn[];
const row = (id: number, title: string, person: string, section = '') =>
  ({ id, title, order: id, duration: 5, attributeValues: { PLATFORM: person, ...(section ? { SECTION: section } : {}) } }) as unknown as RunsheetItemRow;

/** The reader of the Classic roster card and the classic PDF (runsheet 255). */
describe('computePlatformRoles and section headings', () => {
  it('reads the activity, not the heading above it with the same title', () => {
    expect(computePlatformRoles([row(1, 'Sermon', 'Heading Person', 'none'), row(2, 'Sermon', 'Noel Aquino')], columns).preacher).toBe('Noel Aquino');
  });

  it('reads nothing from a heading with a set time when no activity matches', () => {
    expect(computePlatformRoles([row(1, 'MC1 and songs', 'Heading Person', 'length:20'), row(2, 'Offering', 'Liza Ramos')], columns).mc1).toBe('');
  });

  it('reads a row whose SECTION value is empty as the activity it is', () => {
    const plain = row(1, 'Sermon', 'Noel Aquino');
    plain.attributeValues!.SECTION = '';
    expect(computePlatformRoles([plain], columns).preacher).toBe('Noel Aquino');
  });
});
