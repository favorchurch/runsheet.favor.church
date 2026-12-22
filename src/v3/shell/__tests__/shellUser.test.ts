import { initialsOf, toShellUser } from '../shellUser';

describe('toShellUser', () => {
  it('uses the Rock full name, initials, home campus and email', () => {
    expect(
      toShellUser({ email: 'bea@example.test', contact: { id: 1, fullName: 'Bea Villanueva', campusId: 1 } } as any),
    ).toEqual({ name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test', photo: '/api/v3/me/photo?v=1' });
  });

  it('points the photo at the route with the person id, which only separates browser cache entries', () => {
    expect(toShellUser({ contact: { id: 42, fullName: 'Ana Cruz' } } as any).photo).toBe('/api/v3/me/photo?v=42');
    expect(toShellUser({ contact: { id: 7, fullName: 'Ana Cruz' } } as any).photo).not.toBe(
      toShellUser({ contact: { id: 8, fullName: 'Ana Cruz' } } as any).photo,
    );
  });

  it.each([
    ['no contact', { name: 'Dan Cruz' }],
    ['no person id', { contact: { fullName: 'Ana Cruz' } }],
    ['a zero person id', { contact: { id: 0, fullName: 'Ana Cruz' } }],
    ['a fractional person id', { contact: { id: 1.5, fullName: 'Ana Cruz' } }],
  ])('leaves the photo out for %s', (_label, user) => {
    expect(toShellUser(user as any)).not.toHaveProperty('photo');
  });

  it('falls back to nick and last name, then the Auth0 name, then the email', () => {
    expect(toShellUser({ contact: { id: 1, nickName: 'Jun', lastName: 'Reyes' } } as any).name).toBe('Jun Reyes');
    expect(toShellUser({ name: 'Dan Cruz' } as any).name).toBe('Dan Cruz');
    expect(toShellUser({ email: 'x@example.test' } as any)).toMatchObject({ name: 'x@example.test', campus: '' });
  });

  it('leaves the campus empty when the home campus is unknown', () => {
    expect(toShellUser({ contact: { id: 1, fullName: 'A B', campusId: null } } as any).campus).toBe('');
  });
});

describe('initialsOf', () => {
  it.each([
    ['Mara Santos', 'MS'],
    ['Tess Navarro-Villaseñor', 'TN'],
    ['  ana   de la cruz ', 'AC'],
    ['Jun', 'J'],
    ['', '?'],
  ])('%p -> %p', (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});
