import { dropEdge, dropIndex } from '../rows/drag';

/* Issue 351 R1 (C17): the row a dragged row lands on, and which edge of it the 4px line marks. */

const ROWS = [
  { top: 100, bottom: 150 },
  { top: 150, bottom: 230 },
  { top: 230, bottom: 260 },
];

describe('dropIndex', () => {
  it('is the row under the pointer', () => {
    expect(dropIndex(120, ROWS)).toBe(0);
    expect(dropIndex(150, ROWS)).toBe(1);
    expect(dropIndex(259, ROWS)).toBe(2);
  });
  it('is the first row above the table and the last below it', () => {
    expect(dropIndex(10, ROWS)).toBe(0);
    expect(dropIndex(900, ROWS)).toBe(2);
  });
  it('is -1 with no rows', () => {
    expect(dropIndex(100, [])).toBe(-1);
  });
});

describe('dropEdge', () => {
  it('marks the bottom edge moving down, the top edge moving up, nothing in place', () => {
    expect(dropEdge(2, 4)).toBe('after');
    expect(dropEdge(4, 2)).toBe('before');
    expect(dropEdge(3, 3)).toBeNull();
  });
});
