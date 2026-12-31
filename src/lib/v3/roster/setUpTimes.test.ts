import { describe, expect, it } from '@jest/globals';
import { setUpLabel, setUpWord, withSetUpLabels } from './setUpTimes';

describe('setUpWord', () => {
  it.each([
    ['MNL Ingress', 'Ingress'],
    ['MNL EGRESS', 'Egress'],
    ['ingress', 'Ingress'],
    ['BNE Kids egress 8PM', 'Egress'],
    ['MNL Metrotent Ingress 01/03', 'Ingress'],
    ['MNL Metrotent 10AM 01/03', null],
    ['Progress Night', null],
    ['Ingression workshop', null],
    ['Regress', null],
    ['', null],
  ])('%s is %s', (service, word) => expect(setUpWord(service)).toBe(word));
});

describe('withSetUpLabels', () => {
  const labels = (...items: [service: string, date?: string][]) =>
    withSetUpLabels(items.map(([service, date = '2027-01-03']) => ({ service, date }))).map(setUpLabel);

  it('keeps the plain word for one venue a day', () => {
    expect(labels(['MNL Crowne Ingress 12AM'], ['MNL Crowne 9AM'], ['MNL Crowne Egress'])).toEqual(['Ingress', null, 'Egress']);
    expect(labels(['MNL Crowne Ingress'], ['MNL Metrotent Ingress', '2027-01-10'])).toEqual(['Ingress', 'Ingress']);
  });

  it('adds the venue, never the time, when two venues have their own on one day', () => {
    expect(labels(['MNL Crowne Ingress 6AM'], ['MNL Metrotent Ingress 01/03 12:00 AM'], ['MNL Crowne Egress 8PM'])).toEqual([
      'Ingress Crowne',
      'Ingress Metrotent',
      'Egress',
    ]);
  });

  it('leaves the one without a venue as the word', () => {
    expect(labels(['MNL Ingress'], ['MNL Crowne Ingress'])).toEqual(['Ingress', 'Ingress Crowne']);
  });

  it('does not take two duties at one ingress for two venues', () => {
    expect(labels(['MNL Crowne Ingress'], ['MNL Crowne Ingress'])).toEqual(['Ingress', 'Ingress']);
  });
});
