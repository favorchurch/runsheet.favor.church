/**
 * @jest-environment jsdom
 */
import { DRAFT_MAX_AGE_MS } from '@/v3/draft/device/store';
import { forgetPrep, keepPrep, keptPrepKey, loadPrep } from '../kept';

const NOW = Date.parse('2026-12-28T04:00:00Z');
const KEY = keptPrepKey(7, 2291);
const kept = { typed: '07:30', start: 480, at: new Date(NOW).toISOString() };

beforeEach(() => window.localStorage.clear());

it('gives back what was typed to the same person on the same runsheet', () => {
  keepPrep(KEY, kept);
  expect(loadPrep(KEY, NOW)).toEqual(kept);
  expect(loadPrep(keptPrepKey(8, 2291), NOW)).toBeNull();
  expect(loadPrep(keptPrepKey(7, 2292), NOW)).toBeNull();
  forgetPrep(KEY, kept.at);
  expect(loadPrep(KEY, NOW)).toBeNull();
});

it('leaves what another tab has kept since', () => {
  const later = { ...kept, typed: '07:15', at: new Date(NOW + 1000).toISOString() };
  keepPrep(KEY, later);
  forgetPrep(KEY, kept.at);
  expect(loadPrep(KEY, NOW + 1000)).toEqual(later);
});

it('lets it go when a draft would go', () => {
  keepPrep(KEY, kept);
  expect(loadPrep(KEY, NOW + DRAFT_MAX_AGE_MS)).toEqual(kept);
  expect(loadPrep(KEY, NOW + DRAFT_MAX_AGE_MS + 1)).toBeNull();
  expect(window.localStorage.getItem(KEY)).toBeNull();
});

it.each(['not json', 'null', '{"typed":5}', '{"typed":"07:30","start":480,"at":"never"}', '{"typed":"","start":480,"at":"2026-12-28T04:00:00Z"}'])('reads nothing from %s', (raw) => {
  window.localStorage.setItem(KEY, raw);
  expect(loadPrep(KEY, NOW)).toBeNull();
});
