/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WorkspaceBar } from '../WorkspaceBar';

const TABS = <nav aria-label="Services of this day">tabs</nav>;

describe('WorkspaceBar with the services of the day (issue 670)', () => {
  const base = { state: 'edit' as const, layout: 'timeline' as const, onEdit: () => undefined, onFinish: () => undefined };

  it('leads with the tabs, then the Cards and Table buttons; there is no Compare button', () => {
    const onLayoutChange = jest.fn();
    const clear = jest.fn();
    render(<WorkspaceBar {...base} onLayoutChange={onLayoutChange} tabs={TABS} compare={{ active: false, clear }} />);
    const layout = screen.getByRole('group', { name: 'View' });
    expect(within(layout).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cards', 'Table']);
    expect(within(layout).getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation').compareDocumentPosition(layout)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(within(layout).getByRole('button', { name: 'Table' }));
    expect(onLayoutChange).toHaveBeenCalledWith('bulk');
    expect(clear).not.toHaveBeenCalled();
  });

  it('while comparing presses neither view button, and a view button leaves compare', () => {
    const onLayoutChange = jest.fn();
    const clear = jest.fn();
    render(<WorkspaceBar {...base} onLayoutChange={onLayoutChange} tabs={TABS} compare={{ active: true, clear }} />);
    const layout = screen.getByRole('group', { name: 'View' });
    for (const button of within(layout).getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(layout).getByRole('button', { name: 'Cards' }));
    expect(clear).toHaveBeenCalledTimes(1);
    expect(onLayoutChange).toHaveBeenCalledWith('timeline');
  });

  it('shows the tabs while a running service is only read', () => {
    render(<WorkspaceBar {...base} state="read" onLayoutChange={() => undefined} tabs={TABS} />);
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });
});
