/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WorkspaceBar } from '../WorkspaceBar';

describe('WorkspaceBar Compare segment (issue 300)', () => {
  const base = { state: 'edit' as const, layout: 'timeline' as const, onEdit: () => undefined, onFinish: () => undefined };

  it('puts Compare in the Timeline / Bulk edit row and opens compare without changing the layout', () => {
    const onLayoutChange = jest.fn();
    const onCompare = jest.fn();
    render(<WorkspaceBar {...base} onLayoutChange={onLayoutChange} onCompare={onCompare} />);
    const group = screen.getByRole('group', { name: 'Workspace layout' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Timeline', 'Bulk edit', 'Compare']);
    fireEvent.click(within(group).getByRole('button', { name: 'Compare' }));
    expect(onCompare).toHaveBeenCalledTimes(1);
    expect(onLayoutChange).not.toHaveBeenCalled();
    fireEvent.click(within(group).getByRole('button', { name: 'Bulk edit' }));
    expect(onLayoutChange).toHaveBeenCalledWith('bulk');
  });

  it('has no Compare segment without a handler', () => {
    render(<WorkspaceBar {...base} onLayoutChange={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument();
  });
});
