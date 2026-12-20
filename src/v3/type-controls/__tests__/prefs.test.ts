import {
  DEFAULT_TYPE_PREFS,
  MAX_SIZE,
  MIN_SIZE,
  SIZE_STEPS,
  SURFACE_FONTS,
  TYPE_PREFS_KEY,
  TYPE_PREFS_VERSION,
  fontInEffect,
  otherFont,
  parseTypePrefs,
  serializeTypePrefs,
  sizeStep,
  stepSize,
} from '../prefs';

describe('parseTypePrefs', () => {
  it('falls back to Default size and no font picked when nothing is saved', () => {
    expect(parseTypePrefs(null)).toEqual(DEFAULT_TYPE_PREFS);
    expect(parseTypePrefs(undefined)).toEqual(DEFAULT_TYPE_PREFS);
    expect(parseTypePrefs('')).toEqual(DEFAULT_TYPE_PREFS);
    expect(DEFAULT_TYPE_PREFS).toEqual({ size: 0, font: null });
  });

  it('falls back on garbage that is not a JSON object', () => {
    for (const raw of ['{not json', 'null', '42', '"inter"', 'true']) expect(parseTypePrefs(raw)).toEqual(DEFAULT_TYPE_PREFS);
  });

  it('keeps a valid size and a picked font from the current format', () => {
    expect(TYPE_PREFS_VERSION).toBe(2);
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: -3, font: 'inter' }))).toEqual({ size: -3, font: 'inter' });
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: 3, font: 'favor' }))).toEqual({ size: 3, font: 'favor' });
  });

  it('reads a current record with no font as never picked', () => {
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: 1 }))).toEqual({ size: 1, font: null });
  });

  it("keeps a first-release Inter as a pick, but reads a first-release 'favor' as never picked (it was also written by size changes)", () => {
    expect(parseTypePrefs(JSON.stringify({ size: -3, font: 'inter' }))).toEqual({ size: -3, font: 'inter' });
    expect(parseTypePrefs(JSON.stringify({ size: 3, font: 'favor' }))).toEqual({ size: 3, font: null });
    expect(parseTypePrefs(JSON.stringify({ v: 1, size: 0, font: 'favor' }))).toEqual({ size: 0, font: null });
  });

  it('drops an out-of-range, fractional or non-number size and an unknown font, field by field', () => {
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: 4, font: 'inter' }))).toEqual({ size: 0, font: 'inter' });
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: -4 }))).toEqual({ size: 0, font: null });
    expect(parseTypePrefs(JSON.stringify({ size: 1.5 }))).toEqual({ size: 0, font: null });
    expect(parseTypePrefs(JSON.stringify({ size: '2' }))).toEqual({ size: 0, font: null });
    expect(parseTypePrefs(JSON.stringify({ v: 2, size: 2, font: 'Comic Sans' }))).toEqual({ size: 2, font: null });
  });
});

describe('serializeTypePrefs', () => {
  it('writes the font only once one is picked, and reads back the same', () => {
    expect(JSON.parse(serializeTypePrefs({ size: -1, font: null }))).toEqual({ v: 2, size: -1 });
    expect(JSON.parse(serializeTypePrefs({ size: 0, font: 'favor' }))).toEqual({ v: 2, size: 0, font: 'favor' });
    for (const prefs of [
      { size: -1, font: null },
      { size: 2, font: 'favor' },
      { size: 0, font: 'inter' },
    ] as const) {
      expect(parseTypePrefs(serializeTypePrefs(prefs))).toEqual(prefs);
    }
  });
});

describe('fontInEffect', () => {
  it('shows Favorvetica on the Timeline and Inter in the grid until a font is picked', () => {
    expect(SURFACE_FONTS).toEqual({ timeline: 'favor', grid: 'inter' });
    expect(fontInEffect({ size: 0, font: null }, 'timeline')).toBe('favor');
    expect(fontInEffect({ size: 0, font: null }, 'grid')).toBe('inter');
  });

  it('applies a picked font on every surface', () => {
    for (const surface of ['timeline', 'grid'] as const) {
      expect(fontInEffect({ size: 0, font: 'inter' }, surface)).toBe('inter');
      expect(fontInEffect({ size: 0, font: 'favor' }, surface)).toBe('favor');
    }
  });
});

describe('stepSize', () => {
  it('steps one at a time and stops at either end', () => {
    expect(stepSize(0, 1)).toBe(1);
    expect(stepSize(0, -1)).toBe(-1);
    expect(stepSize(MAX_SIZE, 1)).toBeNull();
    expect(stepSize(MIN_SIZE, -1)).toBeNull();
    expect(stepSize(MAX_SIZE, -1)).toBe(2);
    expect(stepSize(MIN_SIZE, 1)).toBe(-2);
  });
});

describe('SIZE_STEPS', () => {
  it('runs seven steps from Smallest at 0.625 to Largest at 1.5 with Default at 1', () => {
    expect(SIZE_STEPS.map((s) => [s.id, s.scale, s.name])).toEqual([
      [-3, 0.625, 'Smallest'],
      [-2, 0.75, 'Smaller'],
      [-1, 0.875, 'Small'],
      [0, 1, 'Default'],
      [1, 1.125, 'Large'],
      [2, 1.25, 'Larger'],
      [3, 1.5, 'Largest'],
    ]);
    expect(MIN_SIZE).toBe(-3);
    expect(MAX_SIZE).toBe(3);
  });

  it('reads an unknown step as Default', () => {
    expect(sizeStep(9).name).toBe('Default');
    expect(sizeStep(-3).scale).toBe(0.625);
  });
});

it('switches between the two fonts and keeps one storage key', () => {
  expect(otherFont('favor')).toBe('inter');
  expect(otherFont('inter')).toBe('favor');
  expect(TYPE_PREFS_KEY).toBe('runsheet.typeControls.v1');
});
