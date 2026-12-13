import { shellFixtures } from '../fixtures';

describe('shell and sign-in gallery renders (SPEC section 13)', () => {
  it.each(['N01', 'N02', 'N03', 'N04', 'N05', 'N06', 'N07'])('registers %s for /dev/v3', (id) => {
    expect(Object.hasOwn(shellFixtures, id)).toBe(true);
  });
});
