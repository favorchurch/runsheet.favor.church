/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { fixturePrepClient } from '@/v3/prep/fixtures/client';
import { EIGHT, NINE, Prepped, world } from '../../__fixtures__/prepHarness';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

beforeAll(() => {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect;
});

const tick = (ms = 40) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe('prep start inline pencil (issue 645)', () => {
  it('removes the Prep row and shows only one pencil beside the first timed activity, without toggling the card', () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    render(<Prepped w={world()} rock={rock} event={NINE} />);

    expect(document.querySelector('.v3-prep')).toBeNull();
    const pencils = document.querySelectorAll<HTMLButtonElement>('.v3-prep-pencil');
    expect(pencils).toHaveLength(1);
    expect(pencils[0]).toHaveAccessibleName('Change prep start, 8:00 AM');

    const firstRow = pencils[0].closest('.v3-ws-item')!;
    const cardBtn = firstRow.querySelector<HTMLButtonElement>('.v3-act-h')!;
    expect(cardBtn).toHaveAttribute('aria-expanded', 'false');
    expect(cardBtn.contains(pencils[0])).toBe(false);

    fireEvent.click(pencils[0]);
    expect(cardBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog', { name: 'Prep start time' })).toBeInTheDocument();
  });

  it('says "1 hr before 9:00 AM" inside the Prep sheet', async () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    render(<Prepped w={world()} rock={rock} event={NINE} />);

    fireEvent.click(document.querySelector('.v3-prep-pencil')!);
    await tick();

    const sheet = screen.getByRole('dialog', { name: 'Prep start time' });
    expect(within(sheet).getByText(/1 hr before 9:00 AM/i)).toBeInTheDocument();
  });

  it('keeps only one pencil after activities are reordered', () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    const w = world();
    const { rerender } = render(<Prepped w={w} rock={rock} event={NINE} />);
    expect(document.querySelectorAll('.v3-prep-pencil')).toHaveLength(1);

    const moved = w.plan;
    const [first, second, ...rest] = moved.activities;
    const reordered = { ...moved, activities: [second, first, ...rest] };
    rerender(<Prepped w={{ ...w, plan: reordered }} rock={rock} event={NINE} />);

    const pencils = document.querySelectorAll('.v3-prep-pencil');
    expect(pencils).toHaveLength(1);
  });

  it('lets an empty runsheet still change its prep start', async () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    const w = world();
    const emptyPlan = { ...w.plan, activities: [] };
    render(<Prepped w={{ ...w, plan: emptyPlan }} rock={rock} event={NINE} />);

    expect(document.querySelector('.v3-prep')).toBeNull();
    const emptyBtn = document.querySelector<HTMLButtonElement>('.v3-prep-empty-b');
    expect(emptyBtn).toBeInTheDocument();
    expect(emptyBtn).toHaveAccessibleName('Change prep start, 8:00 AM');

    fireEvent.click(emptyBtn!);
    await tick();
    const sheet = screen.getByRole('dialog', { name: 'Prep start time' });
    expect(within(sheet).getByText(/1 hr before 9:00 AM/i)).toBeInTheDocument();
  });

  it('hides empty Undo and Redo under 900 px in workspace.css and sizes them at 44 px there', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/v3/workspace/workspace.css'), 'utf8');
    expect(css).toContain('.v3 .v3-wsbar-tools[data-undo-empty] > .v3-wsbar-undo');
    expect(css).toContain('.v3 .v3-wsbar-tools[data-undo-empty]:not([data-formatting])');
    expect(css).toMatch(/\.v3 \.v3-wsbar-tools \.v3-wsbar-undo \{[^}]*width: var\(--touch\);[^}]*height: var\(--touch\);/);
  });

  it('shows only one pencil at the first timed start in Table view, opens PrepSheet, and hides it for viewers', async () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    const { unmount } = render(<Prepped w={world()} rock={rock} event={NINE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const tablePencils = document.querySelectorAll<HTMLButtonElement>('.v3-prep-pencil-tbl');
    expect(tablePencils).toHaveLength(1);
    expect(tablePencils[0]).toHaveAccessibleName('Change prep start, 8:00 AM');
    fireEvent.click(tablePencils[0]);
    await tick();
    expect(screen.getByRole('dialog', { name: 'Prep start time' })).toBeInTheDocument();
    unmount();

    render(<Prepped w={world({ canEdit: false })} rock={rock} event={NINE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(document.querySelectorAll('.v3-prep-pencil-tbl')).toHaveLength(0);
  });

  it('Table prep button stops Enter and Space from reaching the grid, starts no cell edit, and lets Ctrl+Z undo while focused', async () => {
    const rock = fixturePrepClient({ start: EIGHT, event: NINE });
    render(<Prepped w={world()} rock={rock} event={NINE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));

    const btn = document.querySelector<HTMLButtonElement>('.v3-prep-pencil-tbl')!;
    const leaked: string[] = [];
    const onLeak = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') leaked.push(event.key);
    };
    window.addEventListener('keydown', onLeak);

    btn.focus();
    fireEvent.keyDown(btn, { key: 'Enter' });
    fireEvent.keyDown(btn, { key: ' ' });
    window.removeEventListener('keydown', onLeak);
    expect(leaked).toEqual([]);
    expect(document.querySelector('.v3-bk-grid textarea:focus')).toBeNull();

    // Save a change via click, then focus the button and press Ctrl+Z to verify shared undo still bubbles.
    fireEvent.click(btn);
    await tick();
    const sheet = screen.getByRole('dialog', { name: 'Prep start time' });
    fireEvent.change(within(sheet).getByLabelText(/^Prep starts/), { target: { value: '07:45' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await tick();
    expect(rock.held()).toBe('7:45:00 AM');

    const afterBtn = document.querySelector<HTMLButtonElement>('.v3-prep-pencil-tbl')!;
    afterBtn.focus();
    fireEvent.keyDown(afterBtn, { key: 'z', ctrlKey: true });
    await tick();
    expect(rock.held()).toBeNull();
  });
});
