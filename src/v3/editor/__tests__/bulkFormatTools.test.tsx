/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { BulkFormatBar, swatchTop } from '../BulkFormatBar';

/** An editor that records its commands; bold is on. */
function fakeEditor() {
  const ran: string[] = [];
  const chain: Record<string, unknown> = new Proxy({}, { get: (_, name: string) => (name === 'run' ? () => true : (...args: unknown[]) => (ran.push([name, ...args].join(' ')), chain)) });
  const editor = { isDestroyed: false, isFocused: true, chain: () => chain, isActive: (name: unknown) => name === 'bold', getAttributes: () => ({}), on: jest.fn(), off: jest.fn() };
  return { editor: editor as unknown as Editor, ran };
}

const buttons = () => within(screen.getByRole('toolbar', { name: 'Formatting' })).getAllByRole('button');

describe('the Bulk edit bar drawn from the one set of tools (issue 671)', () => {
  it('keeps its tools, their order and their pressed state', () => {
    render(<BulkFormatBar editor={fakeEditor().editor} column="Detail" activity="Sermon" />);
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Text colour',
      'Highlight',
      'Bulleted list',
      'Numbered list',
      'Align left',
      'Align centre',
      'Align right',
      'Clear formatting',
    ]);
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Clear formatting' })).not.toHaveAttribute('aria-pressed');
    const colour = screen.getByRole('button', { name: 'Text colour' });
    expect(colour).not.toHaveAttribute('aria-pressed');
    expect(colour).toHaveAttribute('aria-haspopup', 'dialog');
    expect(colour).toHaveAttribute('aria-expanded', 'false');
  });

  it('runs each tool on the editor, and waits without one', () => {
    const { editor, ran } = fakeEditor();
    const { rerender } = render(<BulkFormatBar editor={editor} />);
    fireEvent.click(screen.getByRole('button', { name: 'Numbered list' }));
    fireEvent.click(screen.getByRole('button', { name: 'Align right' }));
    expect(ran).toEqual(['focus', 'toggleOrderedList', 'focus', 'setTextAlign right']);
    rerender(<BulkFormatBar editor={null} />);
    for (const button of buttons()) expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(ran).toHaveLength(4);
  });

  it('gives every tool and swatch its own command', () => {
    const { editor, ran } = fakeEditor();
    render(<BulkFormatBar editor={editor} />);
    const press = (name: string) => {
      ran.length = 0;
      fireEvent.click(screen.getByRole('button', { name }));
      return ran.slice(1);
    };
    expect(press('Bold')).toEqual(['toggleBold']);
    expect(press('Italic')).toEqual(['toggleItalic']);
    expect(press('Underline')).toEqual(['toggleUnderline']);
    expect(press('Strikethrough')).toEqual(['toggleStrike']);
    expect(press('Bulleted list')).toEqual(['toggleBulletList']);
    expect(press('Numbered list')).toEqual(['toggleOrderedList']);
    expect(press('Align left')).toEqual(['setTextAlign left']);
    expect(press('Align centre')).toEqual(['setTextAlign center']);
    expect(press('Align right')).toEqual(['setTextAlign right']);
    expect(press('Clear formatting')).toEqual(['unsetAllMarks', 'clearNodes', 'unsetTextAlign']);
    const choose = (kind: string, index: number) => {
      fireEvent.click(screen.getByRole('button', { name: kind }));
      ran.length = 0;
      fireEvent.click(screen.getAllByRole('radio')[index]!);
      return ran.slice(1).map((command) => command.split(' ')[0]);
    };
    expect(choose('Text colour', 0)).toEqual(['unsetColor']);
    expect(choose('Text colour', 1)).toEqual(['setColor']);
    expect(choose('Highlight', 0)).toEqual(['unsetBackgroundColor']);
    expect(choose('Highlight', 1)).toEqual(['setBackgroundColor']);
  });

  it('opens swatches under its button and shuts them when the row scrolls', () => {
    render(
      <div>
        <BulkFormatBar editor={fakeEditor().editor} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Highlight' }));
    expect(screen.getByRole('button', { name: 'Highlight' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Highlight' })).toBeInTheDocument();
    fireEvent.scroll(screen.getByRole('toolbar', { name: 'Formatting' }).parentElement!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('where swatches open', () => {
  const button = { top: 500, bottom: 532 };

  it('goes under its button unless a side is asked for, even with no room there', () => {
    expect(swatchTop(button, 160)).toBe(536);
    expect(swatchTop({ top: 700, bottom: 732 }, 400)).toBe(736);
  });

  it('opens over the button when asked, and under it when there is no room above', () => {
    expect(swatchTop(button, 160, 'up')).toBe(336);
    expect(swatchTop({ top: 100, bottom: 132 }, 160, 'up')).toBe(136);
    // Over selected words that lie under the button, they go past them.
    expect(swatchTop({ top: 100, bottom: 132 }, 160, 'up', 180)).toBe(184);
  });

  it('opens under the button when asked, and over it when there is no room below', () => {
    expect(swatchTop(button, 160, 'down')).toBe(536);
    expect(swatchTop({ top: 700, bottom: 732 }, 160, 'down')).toBe(536);
    // Under a bar that stands below the words, "over" is over the words too, never on them.
    expect(swatchTop({ top: 700, bottom: 732 }, 160, 'down', 660)).toBe(496);
  });

  it('takes the side with more room only when neither side of the words has enough', () => {
    expect(swatchTop({ top: 300, bottom: 332 }, 500, 'up', 400)).toBe(404);
    expect(swatchTop({ top: 600, bottom: 632 }, 700, 'up', 680)).toBe(8);
  });
});
