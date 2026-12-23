import { parseView, sameView, withView } from '../viewParam';

describe('view param (issue 336)', () => {
  it('reads Timeline when there is no param, an unknown one, or compare with nothing to compare', () => {
    expect(parseView('').view).toBe('timeline');
    expect(parseView('?view=grid').view).toBe('timeline');
    expect(parseView('?view=compare').view).toBe('timeline');
    expect(parseView('?view=compare&with=abc').view).toBe('timeline');
  });

  it('reads bulk, and compare with its services (valid, unique, at most four)', () => {
    expect(parseView('?view=bulk')).toEqual({ view: 'bulk', with: [] });
    expect(parseView('?view=compare&with=12,13,12,x,0,14,15')).toEqual({ view: 'compare', with: [12, 13, 14, 15] });
  });

  it('returns the first four ids, this service included or not, in order', () => {
    expect(parseView('?view=compare&with=2291,2292,2293,2290,2288')).toEqual({ view: 'compare', with: [2291, 2292, 2293, 2290] });
    expect(parseView('?view=compare&with=2292,2293,2290,2288,2287')).toEqual({ view: 'compare', with: [2292, 2293, 2290, 2288] });
  });

  it('writes the view and keeps every other param; Timeline carries none', () => {
    expect(withView('?from=home&activity=5', { view: 'bulk', with: [] })).toBe('?from=home&activity=5&view=bulk');
    expect(withView('?view=bulk&from=home', { view: 'compare', with: [2, 3] })).toBe('?from=home&view=compare&with=2%2C3');
    expect(withView('?view=compare&with=2&service=9', { view: 'timeline', with: [] })).toBe('?service=9');
    expect(withView('?view=bulk', { view: 'timeline', with: [] })).toBe('');
  });

  it('compares views by name and services', () => {
    expect(sameView({ view: 'compare', with: [1, 2] }, { view: 'compare', with: [1, 2] })).toBe(true);
    expect(sameView({ view: 'compare', with: [1, 2] }, { view: 'compare', with: [2, 1] })).toBe(false);
    expect(sameView({ view: 'bulk', with: [] }, { view: 'timeline', with: [] })).toBe(false);
  });
});
