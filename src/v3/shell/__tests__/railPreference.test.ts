import { RAIL_COOKIE, isRailCollapsed, railCookie } from '../railPreference';

describe('rail preference cookie', () => {
  it('reads only the collapsed value as collapsed', () => {
    expect(isRailCollapsed('collapsed')).toBe(true);
    for (const value of [undefined, null, '', '1', 'true', 'expanded', 'COLLAPSED']) {
      expect(isRailCollapsed(value)).toBe(false);
    }
  });

  it('writes a year-long, site-wide cookie when collapsed and clears it when expanded', () => {
    expect(railCookie(true)).toBe(`${RAIL_COOKIE}=collapsed; path=/; max-age=31536000; samesite=lax`);
    expect(railCookie(false)).toBe(`${RAIL_COOKIE}=; path=/; max-age=0; samesite=lax`);
  });
});
