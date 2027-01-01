import { blockRect, cellCount, edgesOf, grownCorner, rectBetween, spokenBlock, type CellBlock } from '../model';
import { edgeStep, SCROLL_ZONE } from '../useBlockDrag';

/* Issue 671 A: a block of cells, by activity id and column key. */

const ROWS = [
  { id: 1, titleText: 'MC1' },
  { id: 2, titleText: '' },
  { id: 3, titleText: 'Sermon' },
];
const COLUMNS = [
  { key: 'ACTIVITYTITLE', label: 'Activity' },
  { key: 'DURATION', label: 'Duration' },
  { key: 'PEOPLE', label: 'People' },
];
const BLOCK: CellBlock = { anchor: { id: 3, key: 'PEOPLE' }, corner: { id: 1, key: 'DURATION' } };

describe('a block', () => {
  it('spans its two ends whichever way round they are', () => {
    expect(blockRect(BLOCK, ROWS, COLUMNS)).toEqual({ r0: 0, r1: 2, c0: 1, c1: 2 });
    expect(cellCount({ r0: 0, r1: 2, c0: 1, c1: 2 })).toBe(6);
  });

  it('follows its cells when rows move and columns change, and is gone with an end', () => {
    expect(blockRect(BLOCK, [ROWS[2], ROWS[0], ROWS[1]], [COLUMNS[0], COLUMNS[2], COLUMNS[1]])).toEqual({ r0: 0, r1: 1, c0: 1, c1: 2 });
    expect(blockRect(BLOCK, ROWS.slice(0, 2), COLUMNS)).toBeNull();
    expect(blockRect(BLOCK, ROWS, COLUMNS.slice(0, 2))).toBeNull();
  });

  it('says which edges each cell carries', () => {
    const rect = rectBetween({ row: 0, col: 1 }, { row: 2, col: 2 });
    expect(edgesOf(rect, 0, 1)).toBe('t l');
    expect(edgesOf(rect, 1, 1)).toBe('l');
    expect(edgesOf(rect, 2, 2)).toBe('r b');
    expect(edgesOf(rect, 0, 0)).toBeUndefined();
    expect(edgesOf(rectBetween({ row: 0, col: 0 }, { row: 2, col: 2 }), 1, 1)).toBe('in');
    expect(edgesOf(null, 0, 0)).toBeUndefined();
  });

  it('grows one cell at a time or to the edge of the table, and stops there', () => {
    const size = { rows: 3, cols: 3 };
    expect(grownCorner({ row: 1, col: 1 }, 'ArrowUp', false, size)).toEqual({ row: 0, col: 1 });
    expect(grownCorner({ row: 0, col: 1 }, 'ArrowUp', false, size)).toEqual({ row: 0, col: 1 });
    expect(grownCorner({ row: 0, col: 1 }, 'ArrowDown', true, size)).toEqual({ row: 2, col: 1 });
    expect(grownCorner({ row: 1, col: 2 }, 'ArrowLeft', true, size)).toEqual({ row: 1, col: 0 });
    expect(grownCorner({ row: 1, col: 2 }, 'ArrowRight', false, size)).toEqual({ row: 1, col: 2 });
  });

  it('is spoken by size, first and last cell', () => {
    expect(spokenBlock({ r0: 0, r1: 2, c0: 0, c1: 2 }, ROWS, COLUMNS)).toBe('3 rows by 3 columns selected, MC1 Activity to Sermon People');
    expect(spokenBlock({ r0: 1, r1: 1, c0: 1, c1: 2 }, ROWS, COLUMNS)).toBe('1 row by 2 columns selected, Untitled activity Duration to Untitled activity People');
  });
});

describe('dragging near an edge of the room', () => {
  // The room runs from 100 to 500; the drag began at 300.
  const step = (at: number, low: number, high: number) => edgeStep(at, 100, 500, low, high);

  it('moves the table towards the edge the pointer went to, faster the nearer', () => {
    expect(step(500 - SCROLL_ZONE + 2, 300, 466)).toBeGreaterThan(0);
    expect(step(499, 300, 499)).toBeGreaterThan(step(470, 300, 470));
    expect(step(110, 110, 300)).toBeLessThan(0);
    expect(step(900, 300, 900)).toBe(24);
  });

  it('keeps still in the middle, and at an edge the pointer started on and has not moved towards', () => {
    expect(step(300, 100, 500)).toBe(0);
    // Began in the zone by the left edge and moved away from it: no scroll back.
    expect(edgeStep(120, 100, 500, 110, 120)).toBe(0);
    expect(edgeStep(490, 100, 500, 490, 498)).toBe(0);
  });
});
