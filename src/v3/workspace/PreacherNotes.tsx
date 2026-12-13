'use client';

import { LockClosedIcon, PaperClipIcon } from '@heroicons/react/24/outline';
import type { PreacherNote } from '@/types/PreacherNotes';
import { Disclosure } from './Disclosure';
import { formatFileSize } from './model';

export interface PreacherNotesProps {
  channelId: number;
  /** Present only for people entitled to them (the server leaves them out for everyone else). */
  notes: readonly PreacherNote[];
}

function fileCount(notes: readonly PreacherNote[]): string {
  return notes.length === 1 ? '1 file' : `${notes.length} files`;
}

function NotesBody({ channelId, notes }: PreacherNotesProps) {
  return (
    <>
      <p className="v3-small v3-muted v3-ws-gap">
        Only the preacher, service director and producers of this service can see this section.
      </p>
      {notes.length === 0 ? (
        <p className="v3-small v3-muted">No preacher notes have been uploaded.</p>
      ) : (
        <ul className="v3-ws-files">
          {notes.map((note) => {
            const size = formatFileSize(note.size);
            return (
              <li key={note.path}>
                <a
                  href={`/api/runsheet-notes/file?channelId=${channelId}&path=${encodeURIComponent(note.path)}&download=1`}
                  download={note.name}
                >
                  <PaperClipIcon aria-hidden="true" className="v3-ic" />
                  <span className="v3-ws-trunc">{note.name}</span>
                </a>
                {size ? <span className="v3-ws-meta">{size}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Restricted preacher notes in the 1180+ context column. Never part of a share or PDF. */
export function PreacherNotesSection(props: PreacherNotesProps) {
  return (
    <section className="v3-ctx" aria-label="Preacher notes">
      <h2>
        <LockClosedIcon aria-hidden="true" className="v3-ic" /> Preacher notes <span className="v3-n">Restricted</span>
      </h2>
      <NotesBody {...props} />
    </section>
  );
}

export function PreacherNotesDisclosure(props: PreacherNotesProps & { open: boolean; onToggle: () => void }) {
  const { open, onToggle, ...rest } = props;
  return (
    <Disclosure
      icon={<LockClosedIcon aria-hidden="true" className="v3-ic" />}
      title="Preacher notes"
      summary={`${fileCount(rest.notes)} · Restricted`}
      open={open}
      onToggle={onToggle}
    >
      <NotesBody {...rest} />
    </Disclosure>
  );
}
