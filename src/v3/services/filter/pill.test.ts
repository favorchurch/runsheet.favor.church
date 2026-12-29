import fs from 'fs';
import path from 'path';
import { buildServiceRow } from '@/lib/v3/services/serviceList';
import { filterChips, pillFinder } from './index';
import { TONES, toneOf } from './tone';

const css = fs.readFileSync(path.resolve(__dirname, '../../styles/tokens.css'), 'utf8');
/** Every value of a token: Green's first, then Classic's where it has its own. */
const colours = (name: string) => [...css.matchAll(new RegExp(`^  --${name}: (#[0-9a-f]{6});`, 'gm'))].map((match) => match[1]);
const colour = (name: string) => colours(name)[0];
const light = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

describe('the colour of a filter word', () => {
  it('comes from the word alone and stays', () => {
    expect(['metrotent', 'crowne', 'podium', 'prayer', 'presence', 'saturday-youth', 'team-advance', 'family'].map(toneOf)).toEqual([3, 8, 7, 6, 5, 1, 4, 2]);
    for (const word of ['a', 'x-y', 'Ünï', '']) expect(toneOf(word)).toBeGreaterThanOrEqual(1);
    for (const word of ['a', 'x-y', 'Ünï', '']) expect(toneOf(word)).toBeLessThanOrEqual(TONES);
  });

  it('can be read on its tint, and none is the red or blue of a day or the orange', () => {
    const others = ['day-sat', 'day-sun', 'accent', 'accent-text'].map(colour);
    for (let tone = 1; tone <= TONES; tone += 1) {
      expect(contrast(colour(`tone-${tone}-ink`), colour(`tone-${tone}-bg`))).toBeGreaterThanOrEqual(4.5);
      expect(others).not.toContain(colour(`tone-${tone}-ink`));
    }
  });

  it('leaves SAT and SUN readable on the light grounds and on the dark row', () => {
    for (const day of ['day-sat', 'day-sun']) {
      for (const ground of ['bg', 'sunk'].flatMap(colours)) expect(contrast(colour(day), ground)).toBeGreaterThanOrEqual(4.5);
      for (const ground of ['nav-bg', 'nav-cur'].flatMap(colours)) expect(contrast(colour(`${day}-on-dark`), ground)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the tokens of issue 625', () => {
  it('hold in every motion mode, not only the reduced one', () => {
    const base = css.slice(css.indexOf('\n:root {'), css.indexOf('\n}', css.indexOf('\n:root {')));
    const names = Array.from({ length: TONES }, (_, i) => [`tone-${i + 1}-bg`, `tone-${i + 1}-ink`]).flat();
    for (const name of [...names, 'day-sat', 'day-sun', 'day-sat-on-dark', 'day-sun-on-dark', 'aw-track-w', 'aw-track-h', 'aw-knob', 'aw-slide']) {
      expect(base).toContain(`\n  --${name}: `);
    }
  });
});

describe('the word a row carries', () => {
  const rows = ['MNL Crowne', 'MNL Crowne', 'MNL Crowne Kids', 'Global Prayer Night', 'MNL Prayer Night', 'MNL Service'].map((name, i) =>
    buildServiceRow({ id: i, title: `${name} // January ${10 + i}, 2027 // 9AM`, canEdit: false, session: null, growSchedules: [], now: new Date('2026-12-29T09:00:00+08:00') }),
  );

  it('is the narrowest filter word that finds it, never Global, or none', () => {
    const chips = filterChips(rows);
    const pillOf = pillFinder(rows, chips);
    expect(rows.map((row) => pillOf(row)?.label ?? null)).toEqual(['Crowne', 'Crowne', 'Kids', 'Prayer', 'Prayer', null]);
  });
});
