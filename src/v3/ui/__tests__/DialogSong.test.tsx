/**
 * @jest-environment jsdom
 *
 * The Dialog with a head of its own, as a song's window uses it (issue 669), and the others as they were.
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
