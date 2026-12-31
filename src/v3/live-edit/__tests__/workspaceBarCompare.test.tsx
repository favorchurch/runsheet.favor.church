/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { CompareService } from '@/v3/actions/compareModel';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import { WorkspaceBar } from '../WorkspaceBar';

const TEN: CompareService = { channelId: 1, title: 'MNL Crowne', time: '10:00 AM', day: 'today', campus: 'MNL' };
const FOUR: CompareService = { channelId: 2, title: 'MNL Crowne', time: '4:00 PM', day: 'today', campus: 'MNL' };

function set(active: boolean): CompareSet {
  return {
    self: TEN,
    slots: [],
    toggles: [{ service: FOUR, text: '4PM', on: active, blocked: false, name: active ? 'Remove MNL Crowne · 4:00 PM · today from compare' : 'Compare with MNL Crowne · 4:00 PM · today' }],
    active,
    full: false,
    toggle: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
    clear: jest.fn(),
    restore: jest.fn(),
    retry: jest.fn(),
    apply: jest.fn(),
    settling: false,
    songTitle: () => '',
    services: [],
    listing: 'ready',
    retryListing: jest.fn(),
  };
}

describe('WorkspaceBar compare toggles (issue 303, Rico compare R4)', () => {
  const base = { state: 'edit' as const, layout: 'timeline' as const, onEdit: () => undefined, onFinish: () => undefined };

  it('leads with "10AM with" and a toggle per service, then the Cards and Table buttons; there is no Compare button', () => {
    const onLayoutChange = jest.fn();
    const compare = set(false);
    render(<WorkspaceBar {...base} onLayoutChange={onLayoutChange} compare={compare} />);
    const toggles = screen.getByRole('group', { name: 'Services on the same day' });
    expect(toggles).toHaveTextContent(/^10AM with4PM$/);
    const layout = screen.getByRole('group', { name: 'View' });
    expect(within(layout).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cards', 'Table']);
    expect(within(layout).getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument();

    fireEvent.click(within(toggles).getByRole('button', { name: 'Compare with MNL Crowne · 4:00 PM · today' }));
    expect(compare.toggle).toHaveBeenCalledWith(2);
    fireEvent.click(within(layout).getByRole('button', { name: 'Table' }));
    expect(onLayoutChange).toHaveBeenCalledWith('bulk');
    expect(compare.clear).not.toHaveBeenCalled();
  });

  it('while comparing presses neither view button, and a view button leaves compare', () => {
    const onLayoutChange = jest.fn();
    const compare = set(true);
    render(<WorkspaceBar {...base} onLayoutChange={onLayoutChange} compare={compare} />);
    expect(screen.getByRole('button', { name: 'Remove MNL Crowne · 4:00 PM · today from compare' })).toHaveAttribute('aria-pressed', 'true');
    const layout = screen.getByRole('group', { name: 'View' });
    for (const button of within(layout).getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(within(layout).getByRole('button', { name: 'Cards' }));
    expect(compare.clear).toHaveBeenCalledTimes(1);
    expect(onLayoutChange).toHaveBeenCalledWith('timeline');
  });

  it('shows every same-day service as its own toggle in one scrolling part, with the view buttons and Finish editing outside it', () => {
    const svc = (channelId: number, time: string, text: string, on: boolean) => ({
      service: { ...FOUR, channelId, time },
      text,
      on,
      blocked: false,
      name: (on ? 'Remove ' : 'Compare with ') + 'MNL Crowne · ' + time,
    });
    const compare = {
      ...set(true),
      toggles: [svc(2, '12:00 PM', '12PM', true), svc(3, '4:00 PM', '4PM', true), svc(4, '6:00 PM', '6PM', true)],
    };
    render(<WorkspaceBar {...base} state="live-edit" onLayoutChange={() => undefined} compare={compare} presence={<span>JD</span>} />);
    const group = screen.getByRole('group', { name: 'Services on the same day' });
    expect(within(group).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['12PM', 'true'],
      ['4PM', 'true'],
      ['6PM', 'true'],
    ]);
    const scroller = document.querySelector('.v3-wsbar-scroll')!;
    expect(scroller).toContainElement(group);
    // Issue 520 (#482): the view buttons never scroll off the screen.
    const views = screen.getByRole('group', { name: 'View' });
    expect(scroller).not.toContainElement(views);
    expect(views.parentElement).toBe(scroller.parentElement);
    const finish = screen.getByRole('button', { name: 'Finish editing and return to reading' });
    expect(scroller).not.toContainElement(finish);
    expect(finish.parentElement).toBe(scroller.parentElement);
  });

  it('has no scrolling part without toggles', () => {
    render(<WorkspaceBar {...base} state="live-edit" onLayoutChange={() => undefined} compare={{ ...set(false), toggles: [] }} />);
    expect(document.querySelector('.v3-wsbar-scroll')).toBeNull();
  });

  it('has no toggles without another service that day, and names the table Table for view-only people', () => {
    render(<WorkspaceBar {...base} state="view" onLayoutChange={() => undefined} compare={{ ...set(false), toggles: [] }} />);
    expect(screen.queryByRole('group', { name: 'Services on the same day' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table' })).toBeInTheDocument();
  });

  it('in the Table leads with the tabs and has no toggles (issue 670)', () => {
    const compare = set(false);
    render(<WorkspaceBar {...base} layout="bulk" onLayoutChange={() => undefined} tabs={<nav aria-label="Services of this day">tabs</nav>} compare={compare} />);
    expect(screen.queryByRole('group', { name: 'Services on the same day' })).not.toBeInTheDocument();
    expect(document.querySelector('.v3-wsbar-scroll')).toBeNull();
    const views = screen.getByRole('group', { name: 'View' });
    expect(screen.getByRole('navigation').compareDocumentPosition(views)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(within(views).getByRole('button', { name: 'Cards' }));
    expect(compare.clear).not.toHaveBeenCalled();
  });
});
