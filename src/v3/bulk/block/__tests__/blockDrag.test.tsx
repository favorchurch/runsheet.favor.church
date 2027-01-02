/**
 * @jest-environment jsdom
 */
/* Issue 671 A: a drag held past the table's edge, where a scrollbar can take the point from the cell behind it. */
import { renderHook } from '@testing-library/react';
import { useBlockDrag } from '../useBlockDrag';

const BOX = { left: 0, top: 0, right: 1000, bottom: 600 };
/** The strip WebKit's scrollbars take from the cells. */
const SCROLLBAR = 16;

/**
 * A room of 1000 by 600 with one cell under the pointer's start and one in its far corner. The rows end at `rowsEnd`:
 * what stands under the table is no cell.
 */
function room(scrollbars: boolean, rowsEnd = BOX.bottom) {
  const wrap = document.createElement('div');
  const table = document.createElement('table');
  wrap.append(table);
  document.body.append(wrap);
  wrap.getBoundingClientRect = () => BOX as DOMRect;
  const cell = (at: string) => {
    const td = document.createElement('td');
    td.setAttribute('data-cell', at);
    table.insertRow().append(td);
    return td;
  };
  const near = cell('0:0');
  const far = cell('12:8');
  far.getBoundingClientRect = () => ({ ...BOX, left: 500, top: rowsEnd - 50, bottom: rowsEnd }) as DOMRect;
  const asked: Array<[number, number]> = [];
  document.elementsFromPoint = (x: number, y: number) => {
    asked.push([x, y]);
    // WebKit gives the strip a scrollbar covers to the scroller alone.
    if (scrollbars && (x >= BOX.right - SCROLLBAR || y >= BOX.bottom - SCROLLBAR)) return [wrap];
    if (y >= rowsEnd) return [wrap];
    return [x > 500 ? far : near, wrap];
  };
  const onCell = jest.fn();
  const { result } = renderHook(() => useBlockDrag({ wrapRef: { current: wrap }, tableRef: { current: table }, pinnedWidth: () => 0, bottomEdge: () => BOX.bottom }));
  result.current({ x: 100, y: 100, onCell });
  const to = (x: number, y: number) => document.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, buttons: 1 }));
  const release = () => document.dispatchEvent(new MouseEvent('mouseup'));
  return { to, release, onCell, asked };
}

beforeEach(() => {
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
});
afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('a drag held past the edge of the table', () => {
  it('takes the cell behind a scrollbar that covers the point at the edge', () => {
    const { to, release, onCell } = room(true);
    to(1200, 900);
    expect(onCell).toHaveBeenLastCalledWith({ row: 12, col: 8 });
    release();
  });

  it('takes the point at the very edge where nothing covers it', () => {
    const { to, release, onCell, asked } = room(false);
    to(1200, 900);
    expect(onCell).toHaveBeenLastCalledWith({ row: 12, col: 8 });
    expect(asked).toEqual([[BOX.right - 1, BOX.bottom - 1]]);
    release();
  });

  it.each([false, true])('goes on along the last row where the rows end above the edge, scrollbars: %s', (scrollbars) => {
    const { to, release, onCell } = room(scrollbars, 400);
    to(300, 590);
    expect(onCell).toHaveBeenLastCalledWith({ row: 0, col: 0 });
    to(1200, 900);
    expect(onCell).toHaveBeenLastCalledWith({ row: 12, col: 8 });
    release();
  });
});
