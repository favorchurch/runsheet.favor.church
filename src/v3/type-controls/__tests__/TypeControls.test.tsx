/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_TYPE_PREFS, TYPE_PREFS_KEY } from '../prefs';
import { TypeControls } from '../TypeControls';
import { setTypePrefs } from '../useTypePrefs';

const smaller = () => screen.getByRole('button', { name: 'Smaller text' });
const larger = () => screen.getByRole('button', { name: 'Larger text' });
const font = () => screen.getByRole('button', { name: /^Font: / });
const chip = () => screen.getByRole('status');
const html = () => document.documentElement;
const saved = () => JSON.parse(window.localStorage.getItem(TYPE_PREFS_KEY) ?? 'null');

beforeEach(() => {
  // The store is module level: start every test from Default size and Favorvetica.
  act(() => setTypePrefs(DEFAULT_TYPE_PREFS));
  window.localStorage.clear();
});

it('starts at Default with both size buttons on and an empty chip', () => {
  render(<TypeControls />);
  expect(smaller()).toHaveAttribute('aria-disabled', 'false');
  expect(larger()).toHaveAttribute('aria-disabled', 'false');
  expect(font()).toHaveAccessibleName('Font: Favorvetica. Switch to Inter');
  expect(chip()).toHaveTextContent('');
  expect(html()).not.toHaveAttribute('data-tc-size');
  expect(html()).not.toHaveAttribute('data-tc-font');
});

it('steps down to Smallest, then disables A- and goes no further', () => {
  render(<TypeControls />);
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
  render(<TypeControls />);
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

it('toggles the font, saves it on this device and sets it on <html>', () => {
  render(<TypeControls />);
  fireEvent.click(font());
  expect(chip()).toHaveTextContent('Font: Inter');
  expect(html()).toHaveAttribute('data-tc-font', 'inter');
  expect(saved()).toEqual({ size: 0, font: 'inter' });
  expect(font()).toHaveAccessibleName('Font: Inter. Switch to Favorvetica');

  fireEvent.click(font());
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
  for (const button of screen.getAllByRole('button', { name: 'Larger text' })) expect(button).toHaveAttribute('aria-disabled', 'true');
  for (const button of screen.getAllByRole('button', { name: /^Font: Inter/ })) expect(button).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Smaller text' })[0]);
  for (const button of screen.getAllByRole('button', { name: 'Larger text' })) expect(button).toHaveAttribute('aria-disabled', 'false');
});
