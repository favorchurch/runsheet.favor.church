import { toConfirmedPerson } from '../confirmedPerson';

const user = (id: unknown, runsheetCampuses?: string[]) =>
  ({ sub: '1', contact: { id }, ...(runsheetCampuses ? { access: { runsheetCampuses } } : {}) }) as never;

describe('the person the gate confirmed', () => {
  it('is the Rock person and the campuses they may see', () => {
    expect(toConfirmedPerson(user(77, ['MNL', 'BNE']))).toEqual({ personId: 77, campuses: ['MNL', 'BNE'] });
    expect(toConfirmedPerson(user(77))).toEqual({ personId: 77, campuses: [] });
  });

  it.each([0, -1, 1.5, undefined, 'x'])('is nobody for the id %p', (id) => {
    expect(toConfirmedPerson(user(id))).toBeNull();
  });

  it('is nobody without a contact', () => {
    expect(toConfirmedPerson({ sub: '1' } as never)).toBeNull();
  });
});
