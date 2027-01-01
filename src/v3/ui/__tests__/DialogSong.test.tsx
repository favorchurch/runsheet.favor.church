/**
 * @jest-environment jsdom
 *
 * The Dialog with a head of its own, as a song's window uses it (issue 669), and the others as they were.
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MouseEvent } from 'react';
import { Dialog } from '../Dialog';

afterEach(cleanup);

function Song({ page = false, onClose = () => undefined }: { page?: boolean; onClose?: () => void }) {
  return (
    <Dialog open onClose={onClose} size="song" className="mine" headingId="song-title" page={page}>
      <h2 id="song-title">A song</h2>
      <input aria-label="Words" />
    </Dialog>
  );
}

it('is the content alone, named by the heading the content draws', () => {
  render(<Song />);
  const dialog = screen.getByRole('dialog', { name: 'A song' });
  expect(dialog.className).toBe('v3-sheet v3-sheet-song mine');
  expect(dialog.querySelector('.v3-sheet-h, .v3-sheet-b')).toBeNull();
});

it('as a part of the page has no trap, no scrim and no Escape, and keeps its content when that changes', () => {
  const onClose = jest.fn();
  const steps = window.history.length;
  const { rerender } = render(<Song page onClose={onClose} />);
  const field = screen.getByLabelText('Words');
  field.focus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  // Not prevented: Tab goes on to the rest of the page.
  expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(true);
  expect(screen.getByRole('complementary', { name: 'A song' })).not.toHaveAttribute('aria-modal');
  expect(document.querySelector('.v3-scrim')).toBeNull();
  expect(window.history.length).toBe(steps);
  for (const page of [false, true, false]) {
    rerender(<Song page={page} onClose={onClose} />);
    expect(screen.getByLabelText('Words')).toBe(field);
    expect(field).toHaveFocus();
  }
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

describe.each([
  ['window', false],
  ['page', true],
])('the later presses of the click that opened a %s', (_name, page) => {
  /** One press of the mouse, the detail-th in a row at that place: whether its mouse down and its click went on. */
  const press = (target: Element, detail: number) => [fireEvent.mouseDown(target, { detail }), fireEvent.click(target, { detail })];
  const onEdit = jest.fn();
  const onChart = jest.fn((event: MouseEvent) => event.preventDefault());
  const onClose = jest.fn();
  const song = (open: boolean) => (
    <Dialog open={open} onClose={onClose} size="song" headingId="song-title" page={page}>
      <h2 id="song-title">A song</h2>
      <button onClick={onEdit}>Edit</button>
      <a href="#chart" onClick={onChart}>
        Chart
      </a>
    </Dialog>
  );
  const edit = () => screen.getByRole('button', { name: 'Edit' });
  const scrim = () => document.querySelector('.v3-scrim');
  beforeEach(() => jest.clearAllMocks());

  it('do nothing in it, until a press of its own', () => {
    const { rerender } = render(song(false));
    // It stays mounted between two songs, so each opening counts.
    for (const opening of [1, 2]) {
      rerender(song(true));
      for (const target of [edit(), screen.getByRole('link'), scrim()]) {
        if (!target) continue;
        expect(press(target, 2)).toEqual([false, false]);
        expect(press(target, 3)).toEqual([false, false]);
      }
      expect(onEdit).toHaveBeenCalledTimes((opening - 1) * 2);
      expect(onChart).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(press(edit(), 1)).toEqual([true, true]);
      // A double click of its own counts twice.
      expect(press(edit(), 2)).toEqual([true, true]);
      expect(onEdit).toHaveBeenCalledTimes(opening * 2);
      rerender(song(false));
    }
  });

  it('do not hold back a key press, or a double click after it', () => {
    render(song(true));
    press(edit(), 2);
    expect(onEdit).not.toHaveBeenCalled();
    fireEvent.click(edit(), { detail: 0 });
    press(edit(), 2);
    expect(onEdit).toHaveBeenCalledTimes(2);
  });

  it('leave a single press on the scrim to close it', () => {
    render(song(true));
    if (!scrim()) return expect(page).toBe(true);
    press(scrim()!, 2);
    expect(onClose).not.toHaveBeenCalled();
    press(scrim()!, 1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it('a dialog of another size takes every press, as it did', () => {
  const onClose = jest.fn();
  render(
    <Dialog open onClose={onClose} title="Other">
      Body
    </Dialog>,
  );
  fireEvent.click(document.querySelector('.v3-scrim')!, { detail: 2 });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }), { detail: 2 });
  expect(onClose).toHaveBeenCalledTimes(2);
});

it.each([
  ['sheet', 'v3-sheet'],
  ['wide', 'v3-sheet v3-sheet-wide'],
  ['full', 'v3-sheet v3-sheet-full'],
] as const)('leaves the %s dialog as it was', (size, classes) => {
  render(
    <Dialog open onClose={() => undefined} size={size} title="Other" footer="Foot">
      Body
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog', { name: 'Other' });
  expect(dialog.className).toBe(classes);
  expect(Array.from(dialog.children, (part) => part.className)).toEqual(['v3-sheet-h', 'v3-sheet-b', 'v3-sheet-f']);
});

it('is centred without a translate, so that a question opened in it covers the screen', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../styles/v3.css'), 'utf8');
  const rule = /\.v3-sheet-song:not\(\.v3-sheet-full\) \{([^}]*)\}/.exec(css)![1];
  expect(rule).toMatch(/translate: none;/);
  expect(rule).toMatch(/max-height: 90dvh;/);
});
