import { DURATION_HINT, moveCell, parseDuration, pendingText, selectionMove, typedCharacter } from '../cells';

const size = { rows: 3, cols: 4 };

describe('moveCell (A2)', () => {
  it('moves one cell with the arrows and stops at the edges', () => {
    expect(moveCell({ row: 1, col: 1 }, 'ArrowRight', size)).toEqual({ row: 1, col: 2 });
    expect(moveCell({ row: 1, col: 1 }, 'ArrowLeft', size)).toEqual({ row: 1, col: 0 });
    expect(moveCell({ row: 1, col: 1 }, 'ArrowDown', size)).toEqual({ row: 2, col: 1 });
    expect(moveCell({ row: 1, col: 1 }, 'ArrowUp', size)).toEqual({ row: 0, col: 1 });
    expect(moveCell({ row: 0, col: 0 }, 'ArrowLeft', size)).toBeNull();
    expect(moveCell({ row: 0, col: 3 }, 'ArrowRight', size)).toBeNull();
    expect(moveCell({ row: 0, col: 0 }, 'ArrowUp', size)).toBeNull();
    expect(moveCell({ row: 2, col: 0 }, 'ArrowDown', size)).toBeNull();
  });

  it('goes down with Enter and up with Shift+Enter', () => {
    expect(moveCell({ row: 0, col: 2 }, 'Enter', size)).toEqual({ row: 1, col: 2 });
    expect(moveCell({ row: 1, col: 2 }, 'ShiftEnter', size)).toEqual({ row: 0, col: 2 });
    expect(moveCell({ row: 2, col: 2 }, 'Enter', size)).toBeNull();
    expect(moveCell({ row: 0, col: 2 }, 'ShiftEnter', size)).toBeNull();
  });

  it('wraps Tab and Shift+Tab to the next and previous row, and leaves the grid at either end', () => {
    expect(moveCell({ row: 0, col: 3 }, 'Tab', size)).toEqual({ row: 1, col: 0 });
    expect(moveCell({ row: 1, col: 0 }, 'ShiftTab', size)).toEqual({ row: 0, col: 3 });
    expect(moveCell({ row: 2, col: 3 }, 'Tab', size)).toBeNull();
    expect(moveCell({ row: 0, col: 0 }, 'ShiftTab', size)).toBeNull();
  });
});

describe('selectionMove and typedCharacter', () => {
  it('reads the keys that move a selected cell', () => {
    expect(selectionMove({ key: 'ArrowUp', shiftKey: false })).toBe('ArrowUp');
    expect(selectionMove({ key: 'Tab', shiftKey: true })).toBe('ShiftTab');
    expect(selectionMove({ key: 'Enter', shiftKey: true })).toBe('ShiftEnter');
    expect(selectionMove({ key: 'ArrowDown', shiftKey: true })).toBeNull();
    expect(selectionMove({ key: 'a', shiftKey: false })).toBeNull();
  });

  it('takes one printable character and nothing typed with a shortcut key or an input method', () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false };
    expect(typedCharacter({ key: 'a', ...base })).toBe('a');
    expect(typedCharacter({ key: ' ', ...base })).toBe(' ');
    expect(typedCharacter({ key: 'Shift', ...base })).toBeNull();
    expect(typedCharacter({ key: 'F2', ...base })).toBeNull();
    expect(typedCharacter({ key: 'c', ...base, metaKey: true })).toBeNull();
    expect(typedCharacter({ key: 'c', ...base, ctrlKey: true })).toBeNull();
    expect(typedCharacter({ key: 'a', ...base, isComposing: true })).toBeNull();
  });
});

describe('parseDuration (A5)', () => {
  it('takes 2, 2:30 and 1:02:30', () => {
    expect(parseDuration('2')).toBe(2);
    expect(parseDuration('2:30')).toBe(2.5);
    expect(parseDuration('1:02:30')).toBe(62.5);
    expect(parseDuration(' 45 ')).toBe(45);
    expect(parseDuration('0:00')).toBe(0);
    expect(parseDuration('24:00:00')).toBe(1440);
  });

  it('refuses everything else', () => {
    for (const text of ['', 'x', '2:3', '2:60', '1:60:00', '1:02:60', '1:2:30', '4.5', '-1', '1441', '24:00:01', '25:00:00', '2:30:00:00', '2:', ':30']) {
      expect([text, parseDuration(text)]).toEqual([text, null]);
    }
  });

  it('names the three forms in its message', () => {
    expect(DURATION_HINT).toBe('Use 2, 2:30 or 1:02:30.');
  });
});

describe('pendingText', () => {
  it('keeps every key pressed on the same cell before its editor is up, in order', () => {
    expect(pendingText(null, 'a', false)).toBe('a');
    expect(pendingText('a', 'b', true)).toBe('ab');
    expect(pendingText('ab', undefined, true)).toBe('ab');
  });

  it('starts afresh on another cell, and holds nothing when nothing was typed', () => {
    expect(pendingText('ab', 'c', false)).toBe('c');
    expect(pendingText('ab', undefined, false)).toBeNull();
    expect(pendingText(null, undefined, true)).toBeNull();
    expect(pendingText('', '', true)).toBeNull();
  });
});
