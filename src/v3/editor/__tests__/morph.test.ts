import {
  FULL_INSET,
  insetCss,
  insetFor,
  layoutFor,
  lerpInset,
  MORPH_RADIUS_PX,
  poseFrame,
  RISE_PX,
  rowOnScreen,
} from '../morph';

describe('editor morph geometry', () => {
  it('uses the full-screen editor under 600, the panel from 600 and the column from 1180', () => {
    expect([320, 390, 599].map(layoutFor)).toEqual(['phone', 'phone', 'phone']);
    expect([600, 768, 899, 900, 1179].map(layoutFor)).toEqual(['panel', 'panel', 'panel', 'panel', 'panel']);
    expect([1180, 1440].map(layoutFor)).toEqual(['column', 'column']);
  });

  it('clips to the row inside the box with a 12 px radius', () => {
    const inset = insetFor({ top: 0, right: 390, bottom: 844, left: 0 }, { top: 540, right: 390, bottom: 626, left: 0 });
    expect(inset).toEqual({ top: 540, right: 0, bottom: 218, left: 0, radius: MORPH_RADIUS_PX });
    expect(MORPH_RADIUS_PX).toBe(12);
    expect(insetCss(inset)).toBe('inset(540px 0px 218px 0px round 12px)');
    expect(insetCss(FULL_INSET)).toBe('inset(0px 0px 0px 0px round 0px)');
  });

  it('never gives a negative inset to a row that sticks out of the box', () => {
    const inset = insetFor({ top: 0, right: 390, bottom: 844, left: 0 }, { top: -30, right: 400, bottom: 860, left: -5 });
    expect(inset).toMatchObject({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('interpolates the clip from the row to full screen', () => {
    const row = insetFor({ top: 0, right: 390, bottom: 844, left: 0 }, { top: 540, right: 390, bottom: 626, left: 0 });
    expect(lerpInset(row, FULL_INSET, 0)).toEqual(row);
    expect(lerpInset(row, FULL_INSET, 1)).toEqual(FULL_INSET);
    expect(lerpInset(row, FULL_INSET, 0.5)).toEqual({ top: 270, right: 0, bottom: 109, left: 0, radius: 6 });
  });

  it('morphs only from a row that is on screen', () => {
    expect(rowOnScreen({ top: 540, right: 390, bottom: 626, left: 0 }, 844)).toBe(true);
    expect(rowOnScreen({ top: -90, right: 390, bottom: -4, left: 0 }, 844)).toBe(false);
    expect(rowOnScreen({ top: 900, right: 390, bottom: 986, left: 0 }, 844)).toBe(false);
    expect(rowOnScreen({ top: 0, right: 0, bottom: 0, left: 0 }, 844)).toBe(false);
  });

  describe('poseFrame', () => {
    const row = insetFor({ top: 0, right: 390, bottom: 844, left: 0 }, { top: 540, right: 390, bottom: 626, left: 0 });

    it('draws the phone clip part-way between the row and full screen, either direction', () => {
      expect(poseFrame('phone', { kind: 'grow', progress: 0.5, opacity: 1 }, row)).toEqual({ clipPath: 'inset(270px 0px 109px 0px round 6px)', opacity: 1 });
      expect(poseFrame('phone', { kind: 'collapse', progress: 0.25, opacity: 0.4 }, row)).toEqual({
        clipPath: 'inset(135px 0px 54.5px 0px round 3px)',
        opacity: 0.4,
      });
    });

    it('is full screen when the row is not on screen', () => {
      expect(poseFrame('phone', { kind: 'grow', progress: 0.2, opacity: 1 }, null).clipPath).toBe(insetCss(FULL_INSET));
    });

    it('slides the panel and fades its scrim with the same progress', () => {
      expect(poseFrame('panel', { kind: 'grow', progress: 0.25, opacity: 1 }, null)).toEqual({ translate: '75% 0', opacity: 1, scrimOpacity: 0.25 });
      expect(poseFrame('panel', { kind: 'collapse', progress: 0.25, opacity: 1 }, null)).toMatchObject({ translate: '25% 0', scrimOpacity: 0.75 });
    });

    it('rises the column by 12 px as it opens', () => {
      expect(poseFrame('column', { kind: 'grow', progress: 0.5, opacity: 0.5 }, null)).toEqual({ translate: `0 ${RISE_PX / 2}px`, opacity: 0.5 });
      expect(poseFrame('column', { kind: 'grow', progress: 1, opacity: 1 }, null).translate).toBe('0 0px');
    });
  });
});
