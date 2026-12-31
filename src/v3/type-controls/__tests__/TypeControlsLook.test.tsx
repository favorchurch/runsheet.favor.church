/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { LOOK_KEY } from '../look';
import { TypeControls } from '../TypeControls';
import { setLook } from '../useLook';

const aa = () => screen.getByRole('button', { name: 'Text font and size' });
const looks = () => screen.getByRole('group', { name: 'Look' });
const lookButton = (name: 'Rosemary' | 'Classic') => within(looks()).getByRole('button', { name });
const html = () => document.documentElement;
const openSheet = (surface?: 'timeline' | 'grid') => {
  render(<TypeControls surface={surface} />);
  fireEvent.click(aa());
};

beforeEach(() => {
  act(() => setLook('green'));
  window.localStorage.clear();
});

describe('the Look row in the Aa sheet (issue 302, B1)', () => {
  it('is the first row, exactly Rosemary and Classic in the Font row button style, each with a dot, Rosemary pressed', () => {
    openSheet();
    const sheet = screen.getByRole('dialog', { name: 'Text' });
    const groups = within(sheet).getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Look', 'Font', 'Runsheet text size']);
    const buttons = within(looks()).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Rosemary', 'Classic']);
    const fontButtons = within(screen.getByRole('group', { name: 'Font' })).getAllByRole('button');
    for (const button of [...buttons, ...fontButtons]) expect(button).toHaveClass('tc-fo');
    for (const button of buttons) expect(button.querySelector('.tc-lk-sw')).toHaveAttribute('aria-hidden', 'true');
    expect(lookButton('Rosemary')).toHaveAttribute('aria-pressed', 'true');
    expect(lookButton('Classic')).toHaveAttribute('aria-pressed', 'false');
    expect(html()).not.toHaveAttribute('data-look');
  });

  it('still puts focus on the chosen font when the sheet opens', () => {
    openSheet();
    expect(within(screen.getByRole('group', { name: 'Font' })).getByRole('button', { name: 'Favorvetica' })).toHaveFocus();
  });
});

describe('picking a look (B2)', () => {
  it('applies at once, saves on this device, announces it, and keeps the sheet open', () => {
    openSheet();
    fireEvent.click(lookButton('Classic'));
    expect(html()).toHaveAttribute('data-look', 'classic');
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('classic');
    expect(lookButton('Classic')).toHaveAttribute('aria-pressed', 'true');
    expect(lookButton('Rosemary')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('Look: Classic');
    expect(aa()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Text' })).not.toHaveAttribute('inert');

    fireEvent.click(lookButton('Rosemary'));
    expect(html()).not.toHaveAttribute('data-look');
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('green');
    expect(lookButton('Rosemary')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Look: Rosemary');
  });

  it('does nothing, and says nothing, when the look already in effect is tapped', () => {
    openSheet();
    fireEvent.click(lookButton('Rosemary'));
    expect(window.localStorage.getItem(LOOK_KEY)).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('does not touch the text size or font', () => {
    openSheet();
    fireEvent.click(lookButton('Classic'));
    expect(html()).not.toHaveAttribute('data-tc-size');
    expect(html()).not.toHaveAttribute('data-tc-font');
  });

  it('shows the look set outside the sheet (the boot script, another control or a fixture) as pressed', async () => {
    openSheet();
    await act(async () => {
      html().setAttribute('data-look', 'classic');
    });
    expect(lookButton('Classic')).toHaveAttribute('aria-pressed', 'true');
    expect(lookButton('Rosemary')).toHaveAttribute('aria-pressed', 'false');
  });

  it('still applies for this page when storage is blocked', () => {
    openSheet();
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => fireEvent.click(lookButton('Classic'))).not.toThrow();
    spy.mockRestore();
    expect(html()).toHaveAttribute('data-look', 'classic');
    expect(lookButton('Classic')).toHaveAttribute('aria-pressed', 'true');
  });
});
