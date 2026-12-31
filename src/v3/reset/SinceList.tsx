import type { PutBackPreview } from '@/lib/v3/reset/types';
import { Note } from '@/v3/ui';
import { sinceLines } from './words';

const LIST = { marginTop: 'var(--s2)', overflowWrap: 'anywhere' } as const;

/** What was done to the runsheet since the reset, which a put back undoes. */
export function SinceList({ preview }: { preview: PutBackPreview }) {
  const lines = sinceLines(preview);
  const { editing } = preview;
  return (
    <>
      {editing ? (
        <Note tone="warn">
          <b>
            {editing.name} is editing{editing.activity ? ` ${editing.activity}` : ''}.
          </b>{' '}
          What they save can be lost.
        </Note>
      ) : null}
      {lines.length > 0 ? (
        <Note tone="warn">
          <b>Changed since then.</b> This is undone too:
          <ul aria-label="Changed since then" style={LIST}>
            {lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </Note>
      ) : null}
    </>
  );
}
