/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import type { V3PresenceEntry } from '@/lib/v3/store/types';
import { PresenceAvatars } from '../PresenceAvatars';
import { UnseenFlag, useUnseen } from '../useUnseen';

function person(personId: number, displayName: string, editing = false): V3PresenceEntry {
  return {
    channelId: 1,
    personId,
    displayName,
    mode: editing ? 'editing' : 'viewing',
    editingItemId: editing ? 9 : null,
    lastHeartbeatAt: '',
    expiresAt: '',
  };
}

describe('PresenceAvatars', () => {
  it('shows other editors as initials with their names', () => {
    render(<PresenceAvatars people={[person(2, 'Paolo Reyes'), person(3, 'Hannah Lim', true)]} />);
    const group = screen.getByRole('group', { name: 'Also on this service' });
    expect(group).toHaveTextContent('PRHL');
    expect(screen.getByRole('img', { name: 'Paolo Reyes' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Hannah Lim, editing' })).toBeInTheDocument();
  });

  it('caps at three and counts the rest', () => {
    render(<PresenceAvatars people={[1, 2, 3, 4, 5].map((n) => person(n, `Person ${n}`))} />);
    expect(screen.getAllByRole('img')).toHaveLength(4);
    expect(screen.getByRole('img', { name: '2 more' })).toHaveTextContent('+2');
  });

  it('renders nothing when nobody else is here', () => {
    const { container } = render(<PresenceAvatars people={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('useUnseen (Home and Services flags)', () => {
  it('flags services with unseen changes and skips failures', async () => {
    const getAwareness = jest.fn(async (id: number) => {
      if (id === 3) throw new Error('down');
      return { success: true, available: true, awareness: { hasUnseenChanges: id === 1 } } as never;
    });
    const { result } = renderHook(() => useUnseen([2, 1, 3, 1], getAwareness));
    await waitFor(() => expect(Array.from(result.current)).toEqual([1]));
    expect(getAwareness).toHaveBeenCalledTimes(3);
  });

  it('checks the first 60 services in the order given', async () => {
    const getAwareness = jest.fn(async (_id: number) => ({ success: true, available: true, awareness: { hasUnseenChanges: false } }) as never);
    const ids = Array.from({ length: 70 }, (_, i) => 1000 - i);
    renderHook(() => useUnseen(ids, getAwareness));
    await waitFor(() => expect(getAwareness).toHaveBeenCalledTimes(60));
    const checked = getAwareness.mock.calls.map(([id]) => id as number);
    expect(checked).toContain(1000);
    expect(checked).not.toContain(931);
  });

  it('flags nothing when the store is not configured', async () => {
    const getAwareness = jest.fn(async () => ({ success: true, available: false }));
    const { result } = renderHook(() => useUnseen([5], getAwareness));
    await waitFor(() => expect(getAwareness).toHaveBeenCalled());
    expect(result.current.size).toBe(0);
  });

  it('the flag is a dot with words for screen readers', () => {
    render(<UnseenFlag />);
    expect(screen.getByText('Changed since you last opened')).toBeInTheDocument();
  });
});
