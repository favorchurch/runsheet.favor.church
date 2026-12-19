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
const openSheet = () => {
  render(<TypeControls />);
  fireEvent.click(aa());
};
const chip = () => screen.getByRole('status');
const html = () => document.documentElement;
const saved = () => JSON.parse(window.localStorage.getItem(TYPE_PREFS_KEY) ?? 'null');

beforeEach(() => {
  // The store is module level: start every test from Default size and Favorvetica.
  act(() => setTypePrefs(DEFAULT_TYPE_PREFS));
  window.localStorage.clear();
});

it('is one round Aa button that opens and closes the Text sheet: Font, then Size, starting at Default', () => {
  render(<TypeControls />);
  expect(aa()).toHaveTextContent('Aa');
  expect(aa()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('dialog', { name: 'Text' })).not.toBeInTheDocument();
  fireEvent.click(aa());
  const sheet = screen.getByRole('dialog', { name: 'Text' });
  expect(aa()).toHaveAttribute('aria-expanded', 'true');
  expect(sheet).toHaveTextContent(/^TextDoneFontInterFavorvetica\s*SizeA−DefaultA\+$/);
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'true');
  expect(fontButton('Favorvetica')).toHaveFocus();
  expect(smaller()).toHaveAttribute('aria-disabled', 'false');
  expect(larger()).toHaveAttribute('aria-disabled', 'false');
  expect(chip()).toHaveTextContent('');
  expect(html()).not.toHaveAttribute('data-tc-size');
  expect(html()).not.toHaveAttribute('data-tc-font');
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog', { name: 'Text' })).not.toBeInTheDocument();
  expect(aa()).toHaveFocus();
  fireEvent.click(aa());
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Text' })).not.toBeInTheDocument();
});

it('steps down to Smallest, then disables A- and goes no further', () => {
  openSheet();
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Small');
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Smaller');
  fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Smallest');
  expect(smaller()).toHaveAttribute('aria-disabled', 'true');
  expect(larger()).toHaveAttribute('aria-disabled', 'false');
  expect(html()).toHaveAttribute('data-tc-size', '-3');
  expect(saved()).toEqual({ size: -3, font: 'favor' });

  fireEvent.click(smaller());
  expect(html()).toHaveAttribute('data-tc-size', '-3');
  expect(saved()).toEqual({ size: -3, font: 'favor' });
});

it('steps up to Largest, then disables A+ and goes no further', () => {
  openSheet();
  for (let i = 0; i < 3; i++) fireEvent.click(larger());
  expect(chip()).toHaveTextContent('Text size: Largest');
  expect(larger()).toHaveAttribute('aria-disabled', 'true');
  expect(smaller()).toHaveAttribute('aria-disabled', 'false');
  expect(html()).toHaveAttribute('data-tc-size', '3');
  fireEvent.click(larger());
  expect(saved()).toEqual({ size: 3, font: 'favor' });

  // Back to Default drops the attribute.
  for (let i = 0; i < 3; i++) fireEvent.click(smaller());
  expect(chip()).toHaveTextContent('Text size: Default');
  expect(html()).not.toHaveAttribute('data-tc-size');
});

it('picks the font, saves it on this device and sets it on <html>', () => {
  openSheet();
  fireEvent.click(fontButton('Inter'));
  expect(chip()).toHaveTextContent('Font: Inter');
  expect(html()).toHaveAttribute('data-tc-font', 'inter');
  expect(saved()).toEqual({ size: 0, font: 'inter' });
  expect(fontButton('Inter')).toHaveAttribute('aria-pressed', 'true');
  expect(fontButton('Favorvetica')).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(fontButton('Favorvetica'));
  expect(chip()).toHaveTextContent('Font: Favorvetica');
  expect(html()).not.toHaveAttribute('data-tc-font');
  expect(saved()).toEqual({ size: 0, font: 'favor' });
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
