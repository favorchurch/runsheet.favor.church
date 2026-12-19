import { DEFAULT_TYPE_PREFS, MAX_SIZE, MIN_SIZE, SIZE_STEPS, TYPE_PREFS_KEY, otherFont, parseTypePrefs, sizeStep, stepSize } from '../prefs';

describe('parseTypePrefs', () => {
  it('falls back to Default size and Favorvetica when nothing is saved', () => {
    expect(parseTypePrefs(null)).toEqual(DEFAULT_TYPE_PREFS);
    expect(parseTypePrefs(undefined)).toEqual(DEFAULT_TYPE_PREFS);
    expect(parseTypePrefs('')).toEqual(DEFAULT_TYPE_PREFS);
    expect(DEFAULT_TYPE_PREFS).toEqual({ size: 0, font: 'favor' });
  });

  it('falls back on garbage that is not a JSON object', () => {
    for (const raw of ['{not json', 'null', '42', '"inter"', 'true']) expect(parseTypePrefs(raw)).toEqual(DEFAULT_TYPE_PREFS);
  });

  it('keeps a valid size and font', () => {
    expect(parseTypePrefs(JSON.stringify({ size: -3, font: 'inter' }))).toEqual({ size: -3, font: 'inter' });
    expect(parseTypePrefs(JSON.stringify({ size: 3, font: 'favor' }))).toEqual({ size: 3, font: 'favor' });
  });

  it('drops an out-of-range, fractional or non-number size and an unknown font, field by field', () => {
    expect(parseTypePrefs(JSON.stringify({ size: 4, font: 'inter' }))).toEqual({ size: 0, font: 'inter' });
    expect(parseTypePrefs(JSON.stringify({ size: -4 }))).toEqual({ size: 0, font: 'favor' });
    expect(parseTypePrefs(JSON.stringify({ size: 1.5 }))).toEqual({ size: 0, font: 'favor' });
    expect(parseTypePrefs(JSON.stringify({ size: '2' }))).toEqual({ size: 0, font: 'favor' });
    expect(parseTypePrefs(JSON.stringify({ size: 2, font: 'Comic Sans' }))).toEqual({ size: 2, font: 'favor' });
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
