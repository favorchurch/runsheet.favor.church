import { placeWordBar, WORD_GAP, type Box, type WordPlace, type WordRoom } from '../words/placeWordBar';

/** A desktop table: headings end at 100, the foot starts at 830, Activity is pinned up to 460. */
const ROOM: WordRoom = { top: 100, bottom: 830, left: 240, right: 1440, seen: 460 };
const BAR = { width: 218, height: 42 };
const words = (top: number, left: number, width = 100, height = 18): Box => ({ top, left, bottom: top + height, right: left + width });
const covers = (place: WordPlace, box: Box) => place.top < box.bottom && place.top + BAR.height > box.top && place.left < box.right && place.left + BAR.width > box.left;

describe('where the small bar goes (issue 671, F)', () => {
  it('stands above the words, 8px away and centred on them', () => {
    expect(placeWordBar(words(778, 720, 107), ROOM, BAR)).toEqual({ top: 778 - 42 - 8, left: 773.5 - 109, under: false });
  });

  it('goes below, 8px away, when the headings are in the way', () => {
    expect(placeWordBar(words(110, 720), ROOM, BAR)).toEqual({ top: 128 + WORD_GAP, left: 661, under: true });
    // Exactly the room it needs above still counts as room.
    expect(placeWordBar(words(150, 720), ROOM, BAR)).toMatchObject({ top: 100, under: false });
    expect(placeWordBar(words(149, 720), ROOM, BAR)).toMatchObject({ under: true });
  });

  it('goes below the open link field, and above the words without minding it', () => {
    const field = words(128, 700, 200, 40);
    expect(placeWordBar(words(110, 720), ROOM, BAR, field)).toMatchObject({ top: 168 + WORD_GAP, under: true });
    expect(placeWordBar(words(400, 720), ROOM, BAR, words(418, 700, 200, 40))).toMatchObject({ top: 350, under: false });
  });

  it('stays inside the room at the first and the last column', () => {
    // Words that show past the pinned column: the bar is centred on them, and no further out than 8px inside the room.
    expect(placeWordBar(words(400, 470, 20), ROOM, BAR)?.left).toBe(480 - BAR.width / 2);
    expect(placeWordBar(words(400, 241, 230), ROOM, BAR)?.left).toBe(ROOM.left + 8);
    expect(placeWordBar(words(400, 1420, 15), ROOM, BAR)?.left).toBe(ROOM.right - 8 - BAR.width);
  });

  it.each([
    ['scrolled up past the headings', words(70, 720)],
    ['scrolled down past the foot', words(831, 720)],
    ['scrolled under the pinned Activity column', words(400, 300, 150)],
    ['scrolled out to the right', words(400, 1441)],
  ])('hides when the words are %s', (_, box) => {
    expect(placeWordBar(box, ROOM, BAR)).toBeNull();
  });

  it('hides, and so never covers them, when the selected words are too tall for either side', () => {
    expect(placeWordBar(words(120, 720, 100, 690), ROOM, BAR)).toBeNull();
  });

  it('never covers the words and never leaves the room, wherever they are', () => {
    let shown = 0;
    for (let top = 60; top <= 860; top += 7) {
      for (let left = 440; left <= 1420; left += 70) {
        for (const height of [18, 120, 400]) {
          const box = words(top, left, 100, height);
          const place = placeWordBar(box, ROOM, BAR);
          if (!place) continue;
          shown += 1;
          expect(covers(place, box)).toBe(false);
          expect(place.top).toBeGreaterThanOrEqual(ROOM.top);
          expect(place.top + BAR.height).toBeLessThanOrEqual(ROOM.bottom);
          expect(place.left).toBeGreaterThanOrEqual(ROOM.left);
          expect(place.left + BAR.width).toBeLessThanOrEqual(ROOM.right);
        }
      }
    }
    expect(shown).toBeGreaterThan(1000);
  });
});
