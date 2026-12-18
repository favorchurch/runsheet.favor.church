import { backTarget, homeServiceHref, markHistoryStep, openedFromHome, takeHistoryStep } from '../homeReturn';

describe('homeReturn (#281)', () => {
  it('links a Home card to its runsheet with from=home', () => {
    expect(homeServiceHref(42)).toBe('/services/42?from=home');
  });

  it('reads from=home only, taking the first of repeated values', () => {
    expect(openedFromHome('home')).toBe(true);
    expect(openedFromHome(['home', 'services'])).toBe(true);
    expect(openedFromHome(['services', 'home'])).toBe(false);
    expect(openedFromHome('Home')).toBe(false);
    expect(openedFromHome('')).toBe(false);
    expect(openedFromHome(null)).toBe(false);
    expect(openedFromHome(undefined)).toBe(false);
  });

  it('sends Back to Home or Services with a matching label', () => {
    expect(backTarget(true)).toEqual({ href: '/', label: 'Back to Home' });
    expect(backTarget(false)).toEqual({ href: '/services', label: 'Back to Services' });
  });

  it('hands a marked step to the next reader once', () => {
    takeHistoryStep();
    markHistoryStep();
    expect(takeHistoryStep()).toBe(true);
    expect(takeHistoryStep()).toBe(false);
    markHistoryStep(false);
    expect(takeHistoryStep()).toBe(false);
  });
});
