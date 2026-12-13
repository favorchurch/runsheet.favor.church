/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { Menu, type MenuItem } from '../Menu';

function setup(items: MenuItem[], props: Partial<Parameters<typeof Menu>[0]> = {}) {
  render(
    <>
      <Menu label="More actions" trigger="More" items={items} {...props} />
      <button type="button">Outside</button>
    </>,
  );
  return screen.getByRole('button', { name: 'More actions' });
}

const items = (onSelect = jest.fn()): MenuItem[] => [
  { id: 'up', label: 'Move up', onSelect },
  { id: 'down', label: 'Move down', disabled: true, onSelect },
  { id: 'dup', label: 'Duplicate', onSelect },
  { id: 'del', label: 'Delete', danger: true, onSelect },
];

const item = (name: string) => screen.getByRole('menuitem', { name });

describe('Menu keyboard movement', () => {
  it('opens on ArrowDown with focus on the first item, and marks the trigger expanded', () => {
    const trigger = setup(items());
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'More actions' })).toBeInTheDocument();
    expect(item('Move up')).toHaveFocus();
  });

  it('opens on ArrowUp with focus on the last item', () => {
    const trigger = setup(items());
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(item('Delete')).toHaveFocus();
  });

  it('moves with ArrowDown and ArrowUp, wrapping at both ends, and jumps with Home and End', () => {
    const trigger = setup(items());
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Move down')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Delete')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Move up')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Delete')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(item('Move up')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(item('Delete')).toHaveFocus();
  });

  it('keeps one tab stop: only the active item is tabbable', () => {
    const trigger = setup(items());
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    const tabbable = screen.getAllByRole('menuitem').filter((el) => el.getAttribute('tabindex') === '0');
    expect(tabbable).toEqual([item('Move down')]);
  });

  it('closes on Escape and returns focus to the trigger', () => {
    const trigger = setup(items());
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('selects an item, closes and returns focus; a disabled item does nothing', () => {
    const onSelect = jest.fn();
    const trigger = setup(items(onSelect));
    fireEvent.click(trigger);
    fireEvent.click(item('Move down'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(item('Move down')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item('Duplicate'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on Tab and on a click outside', () => {
    const trigger = setup(items());
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('radio menus open on the selected option and mark it checked', () => {
    const trigger = setup(
      [
        { id: 'all', label: 'All', selected: false },
        { id: 'band', label: 'Band', selected: true },
        { id: 'audio', label: 'Audio', selected: false },
      ],
      { selectable: true },
    );
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const band = screen.getByRole('menuitemradio', { name: 'Band' });
    expect(band).toHaveFocus();
    expect(band).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'All' })).toHaveAttribute('aria-checked', 'false');
  });

  it('does not open with no items, so the keyboard is never trapped', () => {
    const trigger = setup([]);
    expect(trigger).toBeDisabled();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('a trigger click while open closes it', () => {
    const trigger = setup(items());
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
