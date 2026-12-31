import { MAX_SCALE, activityAway, clampScale, fitScale, percent, pinchScale, scrollAfterZoom, snapScale, wheelScale } from '../zoom/zoomModel';

describe('zoom model (issue 351 Z1, Z5)', () => {
  it('fits the whole table across the screen, and never above 100%', () => {
    expect(fitScale(1200, 1688)).toBeCloseTo(0.711, 3);
    expect(fitScale(390, 1688)).toBeCloseTo(0.231, 3);
    expect(fitScale(1200, 900)).toBe(1);
    expect(fitScale(0, 900)).toBe(1);
    expect(fitScale(1200, 0)).toBe(1);
  });

  it('holds a scale between the fit and 200%', () => {
    expect(clampScale(5, 0.4)).toBe(MAX_SCALE);
    expect(clampScale(0.1, 0.4)).toBe(0.4);
    expect(clampScale(1.3, 0.4)).toBe(1.3);
    // A table that already fits cannot go below 100%.
    expect(clampScale(0.5, 1)).toBe(1);
    expect(clampScale(Number.NaN, 0.4)).toBe(1);
    // Steps that add up to 200% land on it.
    expect(clampScale(1.9999999999999998, 0.4)).toBe(2);
  });

  it('is at 100% within half a percent of it, so the pill never reads 100% while showing', () => {
    expect(snapScale(0.997)).toBe(1);
    expect(snapScale(1.004)).toBe(1);
    expect(snapScale(1.01)).toBe(1.01);
    expect(clampScale(1.002, 0.4)).toBe(1);
  });

  it('reads Ctrl+scroll and trackpad pinch as a smooth step, with a notch of a mouse wheel kept to a small one', () => {
    expect(wheelScale(1, 0)).toBe(1);
    expect(wheelScale(1, -20)).toBeCloseTo(Math.exp(0.2), 6);
    expect(wheelScale(1, 20)).toBeCloseTo(Math.exp(-0.2), 6);
    // A hundred-pixel notch is no more than a 25-pixel one.
    expect(wheelScale(1, -100)).toBeCloseTo(Math.exp(0.25), 6);
    // Lines count as 16 pixels.
    expect(wheelScale(1, -1, 1)).toBeCloseTo(Math.exp(0.16), 6);
  });

  it('scales by how far two fingers moved apart, from the scale they started at', () => {
    expect(pinchScale(1, 100, 200)).toBe(2);
    expect(pinchScale(1.5, 100, 50)).toBe(0.75);
    expect(pinchScale(1.5, 0, 50)).toBe(1.5);
  });

  it('keeps the point under the pointer where it is', () => {
    // 300 px in from the frame's edge, nothing scrolled: at twice the size that point is 300 px further in.
    expect(scrollAfterZoom(0, 300, 1, 2)).toBe(300);
    expect(scrollAfterZoom(100, 300, 1, 2)).toBe(500);
    expect(scrollAfterZoom(500, 300, 2, 1)).toBe(100);
    expect(scrollAfterZoom(40, 0, 2, 1)).toBe(20);
  });

  it('keeps the point of the table under the pointer with a block above the table that does not scale (issue 520)', () => {
    // 200 of header above; 500 scrolled and 100 down the frame is 400 into the table, which is 800 into it at twice the size.
    expect(scrollAfterZoom(500, 100, 1, 2, 200)).toBe(900);
    expect(scrollAfterZoom(900, 100, 2, 1, 200)).toBe(500);
    // The block itself changes height with the scale (the position bar): the table is found where it starts now.
    expect(scrollAfterZoom(500, 100, 1, 2, 200, 193)).toBe(893);
    // Without a block it is the plain arithmetic.
    expect(scrollAfterZoom(500, 100, 1, 2, 0)).toBe(scrollAfterZoom(500, 100, 1, 2));
    expect(scrollAfterZoom(500, 100, 1, 2)).toBe(1100);
  });

  it('puts Activity away only with the pin off and its width scrolled past', () => {
    expect(activityAway(true, 900, 220)).toBe(false);
    expect(activityAway(false, 0, 220)).toBe(false);
    // A sliver of Activity still showing is not away: only its full width scrolled past is.
    expect(activityAway(false, 176, 220)).toBe(false);
    expect(activityAway(false, 219, 220)).toBe(false);
    expect(activityAway(false, 220, 220)).toBe(true);
    // A fractional width at a zoomed scale: any part of Activity left showing is not away.
    expect(activityAway(false, 220, 220.5)).toBe(false);
    expect(activityAway(false, 220.4, 220.5)).toBe(false);
    expect(activityAway(false, 220.5, 220.5)).toBe(true);
    expect(activityAway(false, 900, 220)).toBe(true);
  });

  it('names the scale as a whole percent', () => {
    expect(percent(2)).toBe('200%');
    expect(percent(0.8)).toBe('80%');
    expect(percent(0.2311)).toBe('23%');
  });
});
