'use client';

import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { htmlToPlainText } from '@/lib/richText';
import type { LastEditor } from '@/lib/v3/plan/types';
import { Button } from '@/v3/ui';

/**
 * Someone else changed the field being edited (SPEC "Collaboration", D12): their version under the
 * field, with Keep mine and Use theirs. Nothing is overwritten until the person chooses.
 */
export function ConflictNote({
  fieldLabel,
  theirs,
  by,
  onKeepMine,
  onUseTheirs,
}: {
  fieldLabel: string;
  theirs: string;
  by?: LastEditor | null;
  onKeepMine: () => void;
  onUseTheirs: () => void;
}) {
  const who = by?.displayName?.trim();
  const first = who ? who.split(/\s+/)[0] : '';
  const text = htmlToPlainText(theirs).replace(/\s+/g, ' ').trim();
  return (
    <div className="v3-note v3-note-warn v3-conflict" role="alert">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        <p className="v3-conflict-t">
          {who ?? 'Someone else'} changed {fieldLabel} while you were typing. Your text is not saved yet.
        </p>
        <p className="v3-small v3-conflict-v">
          <span className="v3-muted">{first ? `${first}’s version:` : 'Their version:'}</span> {text || 'Empty'}
        </p>
        <div className="v3-btns">
          <Button onClick={onKeepMine}>Keep mine</Button>
          <Button onClick={onUseTheirs}>{first ? `Use ${first}’s` : 'Use theirs'}</Button>
        </div>
      </div>
    </div>
  );
}
