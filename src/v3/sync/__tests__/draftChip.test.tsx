/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { SyncSummary } from '../fieldSync';
import { formatSavedTime, SyncChip, type DraftChipState } from '../SyncChip';

const SAVED: SyncSummary = { kind: 'saved', at: null };

function chip(draft: DraftChipState | undefined, summary: SyncSummary = SAVED) {
  const view = render(<SyncChip summary={summary} savedAt="9:46 AM" onRetry={() => undefined} draft={draft} />);
  return view.container.firstElementChild as HTMLElement;
}

describe('SyncChip with a draft (issue 542)', () => {
  it.each<[DraftChipState, string]>([
    [{ kind: 'changed', count: 6 }, '6 not saved'],
    [{ kind: 'changed', count: 1 }, '1 not saved'],
    [{ kind: 'partly', count: 1 }, '1 not saved'],
    [{ kind: 'review', count: 1 }, '1 to review'],
    [{ kind: 'new' }, 'Draft not saved'],
  ])('says %o as "%s", with the dot, in the warn colour', (draft, words) => {
    const node = chip(draft);
    expect(node).toHaveTextContent(words);
    expect(node.textContent).toBe(words);
    expect(node).toHaveClass('v3-sync', 'v3-sync-warn');
    expect(node).toHaveAttribute('role', 'status');
    expect(node.querySelector('.v3-dot')).not.toBeNull();
  });

  it('says Saving in the plain colour', () => {
    const node = chip({ kind: 'saving' });
    expect(node.textContent).toBe('Saving');
    expect(node).not.toHaveClass('v3-sync-warn');
  });

  it('says Offline, not the draft, while offline', () => {
    const node = chip({ kind: 'changed', count: 6 }, { kind: 'offline', waiting: 0 });
    expect(node.textContent).toBe('Offline');
  });

  it('leaves a conflict, and a send that can be retried, in reach over a draft', () => {
    const draft: DraftChipState = { kind: 'changed', count: 6 };
    expect(chip(draft, { kind: 'failed', count: 1, retryable: 1 }).textContent).toBe('1 not saved · Retry');
    expect(chip(draft, { kind: 'conflict', count: 2 }).textContent).toBe('2 to review');
    // Nothing to retry: the draft is what needs saying.
    expect(chip(draft, { kind: 'failed', count: 1, retryable: 0 }).textContent).toBe('6 not saved');
  });

  it('turns from Saving to Saved in the same live region', () => {
    const view = render(<SyncChip summary={SAVED} savedAt="9:47 AM" onRetry={() => undefined} draft={{ kind: 'saving' }} />);
    const region = screen.getByRole('status');
    view.rerender(<SyncChip summary={SAVED} savedAt="9:47 AM" onRetry={() => undefined} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region.textContent).toBe('Saved · 9:47 AM');
  });

  it('keeps one live region, and changes its words only when the state does', () => {
    const props = { summary: SAVED, onRetry: () => undefined };
    const view = render(<SyncChip {...props} draft={{ kind: 'changed', count: 1 }} />);
    const region = screen.getByRole('status');
    const observer = new MutationObserver(() => undefined);
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    view.rerender(<SyncChip {...props} draft={{ kind: 'changed', count: 1 }} />);
    expect(observer.takeRecords()).toEqual([]);
    view.rerender(<SyncChip {...props} draft={{ kind: 'changed', count: 2 }} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region.textContent).toBe('2 not saved');
    expect(observer.takeRecords().length).toBeGreaterThan(0);
    observer.disconnect();
  });
});

/** The markup main draws (b16abf08), kind by kind: with no draft passed nothing about the chip differs. */
describe('SyncChip with no draft', () => {
  it.each<[string, SyncSummary, string, string]>([
    ['saved', SAVED, 'SPAN v3-sync status', 'Saved · 9:46 AM'],
    ['saved at a time', { kind: 'saved', at: 0 }, 'SPAN v3-sync status', `Saved · ${formatSavedTime(0)}`],
    ['saving', { kind: 'saving' }, 'SPAN v3-sync status', 'Saving'],
    ['offline', { kind: 'offline', waiting: 3 }, 'SPAN v3-sync v3-sync-warn status', 'Offline · 3 waiting'],
    ['to review', { kind: 'conflict', count: 2 }, 'SPAN v3-sync v3-sync-bad status', '2 to review'],
    ['failed, to retry', { kind: 'failed', count: 1, retryable: 1 }, 'BUTTON v3-sync v3-sync-bad v3-sync-btn ', '1 not saved · Retry'],
    ['failed, to fix', { kind: 'failed', count: 1, retryable: 0 }, 'SPAN v3-sync v3-sync-bad status', '1 not saved'],
  ])('%s', (_name, summary, shape, words) => {
    const node = chip(undefined, summary);
    expect(`${node.tagName} ${node.className} ${node.getAttribute('role') ?? ''}`).toBe(shape);
    expect(node.textContent).toBe(words);
    expect(node.querySelector('svg')).not.toBeNull();
    expect(node.querySelector('.v3-dot')).toBeNull();
  });
});
