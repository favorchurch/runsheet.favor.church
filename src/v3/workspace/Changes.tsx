'use client';

import { Dot } from '@/v3/ui';
import type { WorkspaceChanges } from './types';

/** The bar above the timeline that counts unseen changes (SPEC "Change awareness"). */
export function ChangeBar({ changes }: { changes: WorkspaceChanges }) {
  const count = changes.items.length;
  if (count === 0) return null;
  return (
    <div className="v3-chg-bar" role="status">
      <Dot />
      <span>
        {count} {count === 1 ? 'change' : 'changes'} since you last opened. Latest {changes.latest}.
      </span>
      {changes.onMarkSeen ? (
        <button type="button" className="v3-btn v3-btn-quiet" onClick={changes.onMarkSeen}>
          Mark as seen
        </button>
      ) : null}
    </div>
  );
}

/** "Recent changes" in the 1180+ context column. */
export function RecentChangesSection({ changes }: { changes: WorkspaceChanges }) {
  if (changes.items.length === 0) return null;
  return (
    <section className="v3-ctx" aria-label="Recent changes">
      <h2>Recent changes</h2>
      <ul className="v3-ws-chg-list">
        {changes.items.map((change, index) => (
          <li key={`${change.itemId ?? 'x'}-${index}`}>
            <Dot />
            <span>
              <span className="v3-ws-b">{change.title}</span>
              <span className="v3-ws-meta">
                {change.text}
                {change.by ? ` · ${change.by}, ${change.when}` : ` · ${change.when}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
