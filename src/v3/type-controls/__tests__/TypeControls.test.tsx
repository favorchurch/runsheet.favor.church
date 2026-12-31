/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_TYPE_PREFS, TYPE_PREFS_KEY } from '../prefs';
import { TypeControls } from '../TypeControls';
import { setTypePrefs } from '../useTypePrefs';

const aa = () => screen.getByRole('button', { name: 'Text font and size' });
const smaller = () => screen.getByRole('button', { name: 'Smaller text' });
const larger = () => screen.getByRole('button', { name: 'Larger text' });
const fontButton = (name: 'Inter' | 'Favorvetica') => within(screen.getByRole('group', { name: 'Font' })).getByRole('button', { name });
/** Renders the controls with the Text sheet open (the Aa button opens it). */
const openSheet = (surface?: 'timeline' | 'grid') => {
  render(<TypeControls surface={surface} />);
  fireEvent.click(aa());
};
const chip = () => screen.getByRole('status');
const html = () => document.documentElement;
const saved = () => JSON.parse(window.localStorage.getItem(TYPE_PREFS_KEY) ?? 'null');

beforeEach(() => {
  // The store is module level: start every test from Default size and no font picked.
  act(() => setTypePrefs(DEFAULT_TYPE_PREFS));
  window.localStorage.clear();
});

it('is one round Aa button with a name and aria-expanded that opens the Text sheet: Look, Font, then Size, starting at 100%', () => {
  render(<TypeControls />);
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(aa()).toHaveAccessibleName('Text font and size');
  expect(aa()).toHaveTextContent('Aa');
  fireEvent.click(aa());
  const sheet = screen.getByRole('dialog', { name: 'Text' });
  expect(aa()).toHaveAttribute('aria-expanded', 'true');
  expect(aa()).toHaveAccessibleName('Text font and size');
  expect(aa()).toHaveAttribute('aria-controls', sheet.id);
  // No header, no Done, no "Look", "Font" or "Size" labels, and the size is a percentage, not a name.
  expect(sheet).toHaveTextContent(/^RosemaryClassicInterFavorvetica\s*A−100%A\+$/);
  expect(within(sheet).queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'true');
  expect(fontButton('Favorvetica')).toHaveFocus();
  expect(smaller()).toHaveAttribute('aria-disabled', 'false');
  expect(larger()).toHaveAttribute('aria-disabled', 'false');
  expect(chip()).toHaveTextContent('');
  expect(html()).not.toHaveAttribute('data-tc-size');
  expect(html()).not.toHaveAttribute('data-tc-font');
});

it('shows the percentage of Default for each of the seven steps', () => {
  openSheet();
  const percent = () => document.querySelector('.tc-size-n')?.textContent;
  for (let i = 0; i < 3; i++) fireEvent.click(smaller());
  const seen = [percent()];
  for (let i = 0; i < 6; i++) {
    fireEvent.click(larger());
    seen.push(percent());
  }
  expect(seen).toEqual(['63%', '75%', '88%', '100%', '113%', '125%', '150%']);
});

it('keeps the sheet mounted and inert while closed, so it cannot be focused or read, and live while open', () => {
  const { container } = render(<TypeControls />);
  const sheet = container.querySelector<HTMLElement>('.tc-sheet')!;
  expect(sheet).toHaveAttribute('aria-hidden', 'true');
  expect(sheet).toHaveAttribute('inert');
  expect(aa()).toHaveAttribute('aria-controls', sheet.id);
  fireEvent.click(aa());
  expect(sheet).not.toHaveAttribute('inert');
  expect(sheet).not.toHaveAttribute('aria-hidden', 'true');
  fireEvent.click(aa());
  expect(sheet).toHaveAttribute('inert');
  expect(sheet).toHaveAttribute('aria-hidden', 'true');
});

it('closes with the X (the button) and with Escape, and returns focus to the button', () => {
  render(<TypeControls />);
  fireEvent.click(aa());
  expect(fontButton('Favorvetica')).toHaveFocus();
  fireEvent.click(aa());
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(aa()).toHaveFocus();

  fireEvent.click(aa());
  expect(aa()).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(aa()).toHaveFocus();
});

it('closes on a press outside without moving focus to the button, and ignores a press inside', () => {
  render(
    <>
      <button type="button">elsewhere</button>
      <TypeControls />
    </>,
  );
  fireEvent.click(aa());
  fireEvent.pointerDown(smaller());
  expect(aa()).toHaveAttribute('aria-expanded', 'true');
  fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(aa()).not.toHaveFocus();
});

it('goes Rosemary, Classic, Inter, Favorvetica, A-, A+, the X and round again with Tab, and back with Shift+Tab', () => {
  openSheet();
  const look = (name: 'Rosemary' | 'Classic') => within(screen.getByRole('group', { name: 'Look' })).getByRole('button', { name });
  const order = [look('Rosemary'), look('Classic'), fontButton('Inter'), fontButton('Favorvetica'), smaller(), larger(), aa()];
  look('Rosemary').focus();
  const visited: Element[] = [document.activeElement as Element];
  for (let i = 0; i < order.length; i++) {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' });
    visited.push(document.activeElement as Element);
  }
  expect(visited).toEqual([...order, order[0]]);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(aa());
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(larger());
});

it('a second tap on the button closes the sheet and changes nothing else', () => {
  render(<TypeControls />);
  fireEvent.click(aa());
  fireEvent.click(aa());
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(window.localStorage.getItem(TYPE_PREFS_KEY)).toBeNull();
  expect(html()).not.toHaveAttribute('data-tc-size');
  expect(chip()).toHaveTextContent('');
});

it('steps down to Smallest, then disables A- and goes no further', () => {
  openSheet();
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Small, 88%');
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Smaller, 75%');
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Smallest, 63%');
  expect(smaller()).toHaveAttribute('aria-disabled', 'true');
  expect(larger()).toHaveAttribute('aria-disabled', 'false');
  expect(html()).toHaveAttribute('data-tc-size', '-3');
  expect(saved()).toEqual({ v: 2, size: -3 });

  fireEvent.click(smaller());
  expect(html()).toHaveAttribute('data-tc-size', '-3');
  expect(saved()).toEqual({ v: 2, size: -3 });
});

it('steps up to Largest, then disables A+ and goes no further', () => {
  openSheet();
  fireEvent.click(larger());
  expect(chip()).toHaveTextContent('Text size: Large, 113%');
  fireEvent.click(larger());
  expect(chip()).toHaveTextContent('Text size: Larger, 125%');
  fireEvent.click(larger());
  expect(chip()).toHaveTextContent('Text size: Largest, 150%');
  expect(larger()).toHaveAttribute('aria-disabled', 'true');
  expect(smaller()).toHaveAttribute('aria-disabled', 'false');
  expect(html()).toHaveAttribute('data-tc-size', '3');
  fireEvent.click(larger());
  expect(saved()).toEqual({ v: 2, size: 3 });

  // Back to Default drops the attribute.
  for (let i = 0; i < 3; i++) fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Default, 100%');
  expect(html()).not.toHaveAttribute('data-tc-size');
});

it('picks the font, saves it on this device and sets it on <html>', () => {
  openSheet();
  fireEvent.click(fontButton('Inter'));
  expect(chip()).toHaveTextContent('Font: Inter');
  expect(html()).toHaveAttribute('data-tc-font', 'inter');
  expect(saved()).toEqual({ v: 2, size: 0, font: 'inter' });
  expect(fontButton('Inter')).toHaveAttribute('aria-pressed', 'true');
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'false');

  // Favorvetica picked is set too, so the grid and compare table show it instead of their Inter default.
  fireEvent.click(fontButton('Favorvetica'));
  expect(chip()).toHaveTextContent('Font: Favorvetica');
  expect(html()).toHaveAttribute('data-tc-font', 'favor');
  expect(saved()).toEqual({ v: 2, size: 0, font: 'favor' });
});

it('in the grid with no font picked, shows Inter pressed and saves nothing until a font is tapped', () => {
  openSheet('grid');
  expect(fontButton('Inter')).toHaveAttribute('aria-pressed', 'true');
  expect(fontButton('Inter')).toHaveFocus();
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'false');
  expect(html()).not.toHaveAttribute('data-tc-font');
  fireEvent.click(larger());
  expect(saved()).toEqual({ v: 2, size: 1 });
  expect(fontButton('Inter')).toHaveAttribute('aria-pressed', 'true');

  // Tapping the font shown makes it a pick, so it then holds on the Timeline too.
  fireEvent.click(fontButton('Inter'));
  expect(chip()).toHaveTextContent('Font: Inter');
  expect(html()).toHaveAttribute('data-tc-font', 'inter');
  expect(saved()).toEqual({ v: 2, size: 1, font: 'inter' });
});

it('on the Timeline with no font picked, tapping Favorvetica saves it as a pick for every surface', () => {
  openSheet('timeline');
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(fontButton('Favorvetica'));
  expect(chip()).toHaveTextContent('Font: Favorvetica');
  expect(html()).toHaveAttribute('data-tc-font', 'favor');
  expect(saved()).toEqual({ v: 2, size: 0, font: 'favor' });
});

it('shows each surface its own pressed font for the same saved prefs', () => {
  const pressed = (saved: unknown) => {
    window.localStorage.setItem(TYPE_PREFS_KEY, JSON.stringify(saved));
    const { unmount } = render(
      <>
        <TypeControls surface="timeline" />
        <TypeControls surface="grid" />
      </>,
    );
    for (const button of screen.getAllByRole('button', { name: 'Text font and size' })) fireEvent.click(button);
    const result = screen
      .getAllByRole('group', { name: 'Font' })
      .map((group) => within(group).getByRole('button', { pressed: true }).textContent);
    unmount();
    return result;
  };
  // [Timeline, grid]
  expect(pressed({ v: 2, size: 0 })).toEqual(['Favorvetica', 'Inter']);
  // A first-release 'favor' was also written by size changes: read as never picked.
  expect(pressed({ size: 0, font: 'favor' })).toEqual(['Favorvetica', 'Inter']);
  expect(pressed({ v: 2, size: 0, font: 'favor' })).toEqual(['Favorvetica', 'Favorvetica']);
  expect(pressed({ size: 0, font: 'inter' })).toEqual(['Inter', 'Inter']);
});

it('reads a saved choice back and shares it between mounted controls', () => {
  window.localStorage.setItem(TYPE_PREFS_KEY, JSON.stringify({ size: 3, font: 'inter' }));
  render(
    <>
      <TypeControls />
      <TypeControls />
    </>,
  );
  for (const button of screen.getAllByRole('button', { name: 'Text font and size' })) fireEvent.click(button);
  for (const button of screen.getAllByRole('button', { name: 'Larger text' })) expect(button).toHaveAttribute('aria-disabled', 'true');
  for (const group of screen.getAllByRole('group', { name: 'Font' })) expect(within(group).getByRole('button', { name: 'Inter' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getAllByRole('button', { name: 'Smaller text' })[0]);
  for (const button of screen.getAllByRole('button', { name: 'Larger text' })) expect(button).toHaveAttribute('aria-disabled', 'false');
});
