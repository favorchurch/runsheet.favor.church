/**
 * @jest-environment jsdom
 */
import { historyShortcut, isTableTarget } from '../keys';

const press = (key: string, init: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
  historyShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...init });

describe('historyShortcut (B4)', () => {
  it('reads Ctrl or Cmd with Z as undo, with Shift as redo, and with Y as redo', () => {
    expect(press('z', { ctrlKey: true })).toBe('undo');
    expect(press('z', { metaKey: true })).toBe('undo');
    expect(press('Z', { metaKey: true, shiftKey: true })).toBe('redo');
    expect(press('Z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(press('y', { ctrlKey: true })).toBe('redo');
    expect(press('y', { metaKey: true })).toBe('redo');
  });

  it('ignores a plain letter, other letters, Alt chords and Shift+Y', () => {
    expect(press('z')).toBeNull();
    expect(press('x', { ctrlKey: true })).toBeNull();
    expect(press('z', { ctrlKey: true, altKey: true })).toBeNull();
    expect(press('y', { ctrlKey: true, shiftKey: true })).toBeNull();
  });
});

describe('isTableTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('takes keys with nothing focused, and from the grid or the workspace bar', () => {
    document.body.innerHTML = '<div class="v3-bk"><table><tbody><tr><td id="cell"></td></tr></tbody></table></div><div class="v3-wsbar"><button id="undo"></button></div><input id="search" />';
    expect(isTableTarget(document.body)).toBe(true);
    expect(isTableTarget(null)).toBe(true);
    expect(isTableTarget(document.getElementById('cell'))).toBe(true);
    expect(isTableTarget(document.getElementById('undo'))).toBe(true);
  });

  it('leaves a field inside the grid that is not a cell field its own undo (the link field)', () => {
    document.body.innerHTML = '<div class="v3-bk"><table><tbody><tr><td data-cell="0:1"><input id="cell" data-bk-field /><input id="url" class="v3-bk-url" /></td></tr></tbody></table></div>';
    expect(isTableTarget(document.getElementById('cell'))).toBe(true);
    expect(isTableTarget(document.getElementById('url'))).toBe(false);
  });

  it('leaves another field its own undo', () => {
    document.body.innerHTML = '<input id="search" /><div role="dialog"><textarea id="note"></textarea></div>';
    expect(isTableTarget(document.getElementById('search'))).toBe(false);
    expect(isTableTarget(document.getElementById('note'))).toBe(false);
  });
});

describe('a menu or picker open over the table', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each(['menu', 'dialog', 'alertdialog'])('keeps the keys from the table while a %s is open', (role) => {
    document.body.innerHTML = `<div role="${role}"></div>`;
    expect(isTableTarget(document.body)).toBe(false);
  });

  it('takes them again when the sheet that stays in the page is closed', () => {
    document.body.innerHTML = '<div role="dialog" aria-hidden="true"></div>';
    expect(isTableTarget(document.body)).toBe(true);
  });
});
