import { CARET_GAP, swatchScroll } from '../caretInView';

describe('swatchScroll', () => {
  const SWATCH = 341;
  const HEAD = 100;

  it('moves the last line of the words until it is CARET_GAP above the swatches', () => {
    expect(swatchScroll({ top: 440, bottom: 460 }, SWATCH, HEAD)).toBe(460 - (SWATCH - CARET_GAP));
  });

  it('moves no further than the first line may go up under the headings', () => {
    expect(swatchScroll({ top: 120, bottom: 420 }, SWATCH, HEAD)).toBe(120 - (HEAD + CARET_GAP));
  });

  it('does not move words already clear of the swatches', () => {
    expect(swatchScroll({ top: 140, bottom: 160 }, SWATCH, HEAD)).toBe(0);
    expect(swatchScroll({ top: 300, bottom: SWATCH - CARET_GAP }, SWATCH, HEAD)).toBe(0);
  });

  it('does not move words whose first line is already under the headings', () => {
    expect(swatchScroll({ top: 60, bottom: 400 }, SWATCH, HEAD)).toBe(0);
  });
});
