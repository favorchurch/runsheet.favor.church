'use client';

import { useEffect, useRef, useState } from 'react';
import { LockClosedIcon, PaperClipIcon, PlusIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { PREACHER_NOTES_MAX_BYTES } from '@/lib/preacherNotes';
import type { PreacherNote } from '@/types/PreacherNotes';
import { Button, IconButton, Note, Spinner } from '@/v3/ui';
import { Disclosure } from './Disclosure';
import { formatFileSize } from './model';

export interface PreacherNotesProps {
  channelId: number;
  /** Present only for people entitled to them (the server leaves them out for everyone else). */
  notes: readonly PreacherNote[];
  /** Called with the full list after a note is added or removed, so the other copy of this section follows. */
  onNotesChange?: (notes: readonly PreacherNote[]) => void;
  /** Anyone who may edit this runsheet may add and remove notes (false while reading a running service). */
  canEdit?: boolean;
  /** Uploads and removals need Rock to answer, so they are off while offline. */
  offline?: boolean;
}

interface PendingUpload {
  id: string;
  name: string;
  status: 'uploading' | 'error';
  error?: string;
}

function fileCount(notes: readonly PreacherNote[]): string {
  return notes.length === 1 ? '1 file' : `${notes.length} files`;
}

/** Checks the browser can do before sending; the upload route enforces the same rules again. */
function precheck(file: File): string | null {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) return 'Only PDF files are allowed.';
  if (file.size > PREACHER_NOTES_MAX_BYTES) return 'File size exceeds maximum allowed size (4.4 MB).';
  return null;
}

/**
 * The notes shown in both copies of the section (the context column and the disclosure are both
 * mounted, one hidden by width). A fresh plan from the server replaces what was shown.
 */
export function usePreacherNotes(initial: readonly PreacherNote[] | undefined) {
  const [notes, setNotes] = useState<readonly PreacherNote[] | undefined>(initial);
  useEffect(() => setNotes(initial), [initial]);
  return [notes, setNotes] as const;
}

function NotesBody({ channelId, notes, onNotesChange, canEdit = false, offline = false }: PreacherNotesProps) {
  const setNotes = (next: readonly PreacherNote[]) => onNotesChange?.(next);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const editable = canEdit && !offline;
  const uploading = pending.some((item) => item.status === 'uploading');

  const patchPending = (id: string, patch: Partial<PendingUpload>) =>
    setPending((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const upload = async (files: File[]) => {
    setError(null);
    for (const file of files) {
      const id = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const refused = precheck(file);
      if (refused) {
        setPending((prev) => [...prev, { id, name: file.name, status: 'error', error: refused }]);
        continue;
      }
      setPending((prev) => [...prev, { id, name: file.name, status: 'uploading' }]);
      try {
        const body = new FormData();
        body.append('file', file);
        const res = await fetch(`/api/runsheet-notes/upload?channelId=${channelId}`, { method: 'POST', body });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          patchPending(id, { status: 'error', error: data?.error || 'Failed to upload note.' });
          continue;
        }
        if (Array.isArray(data.notes)) setNotes(data.notes);
        setPending((prev) => prev.filter((item) => item.id !== id));
      } catch {
        patchPending(id, { status: 'error', error: 'An unexpected error occurred during upload.' });
      }
    }
  };

  const remove = async (path: string) => {
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch(`/api/runsheet-notes?channelId=${channelId}&path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setNotes(Array.isArray(data.notes) ? data.notes : notes.filter((note) => note.path !== path));
        setConfirmPath(null);
      } else {
        setConfirmPath(null);
        setError(data?.error || 'Failed to remove note.');
      }
    } catch {
      setConfirmPath(null);
      setError('Failed to remove note.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <p className="v3-small v3-muted v3-ws-gap">Anyone who can edit this runsheet can see and edit this section.</p>
      {error ? (
        <div className="v3-ws-note" role="alert">
          <Note tone="bad">{error}</Note>
        </div>
      ) : null}
      {notes.length === 0 && pending.length === 0 ? (
        <p className="v3-small v3-muted">No preacher notes have been uploaded.</p>
      ) : (
        <ul className="v3-ws-files">
          {notes.map((note) => {
            const size = formatFileSize(note.size);
            if (editable && confirmPath === note.path) {
              return (
                <li key={note.path} className="v3-ws-confirm">
                  <p className="v3-small">Remove {note.name}? The file stays in Rock&apos;s Asset Manager.</p>
                  <div className="v3-ws-fa">
                    <Button variant="danger" busy={removing} busyLabel="Removing" onClick={() => remove(note.path)}>
                      Remove
                    </Button>
                    <Button disabled={removing} onClick={() => setConfirmPath(null)}>
                      Cancel
                    </Button>
                  </div>
                </li>
              );
            }
            return (
              <li key={note.path}>
                <a
                  href={`/api/runsheet-notes/file?channelId=${channelId}&path=${encodeURIComponent(note.path)}&download=1`}
                  download={note.name}
                >
                  <PaperClipIcon aria-hidden="true" className="v3-ic" />
                  <span className="v3-ws-trunc">{note.name}</span>
                </a>
                <span className="v3-ws-fa">
                  {size ? <span className="v3-ws-meta">{size}</span> : null}
                  {editable ? (
                    <IconButton
                      label={`Remove ${note.name}`}
                      icon={<TrashIcon aria-hidden="true" className="v3-ic" />}
                      onClick={() => setConfirmPath(note.path)}
                    />
                  ) : null}
                </span>
              </li>
            );
          })}
          {pending.map((item) => (
            <li key={item.id} className="v3-ws-pending">
              <span className="v3-ws-pend-n">
                {item.status === 'uploading' ? <Spinner /> : null}
                <span className="v3-ws-trunc">{item.name}</span>
              </span>
              {item.status === 'uploading' ? (
                <span className="v3-ws-meta">Uploading</span>
              ) : (
                <span className="v3-ws-fa">
                  <IconButton
                    label={`Dismiss error for ${item.name}`}
                    icon={<XMarkIcon aria-hidden="true" className="v3-ic" />}
                    onClick={() => setPending((prev) => prev.filter((p) => p.id !== item.id))}
                  />
                </span>
              )}
              {item.status === 'error' ? (
                <p className="v3-ws-pend-e" role="alert">
                  {item.error}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <div className="v3-ws-after">
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            aria-label="Attach PDF"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length > 0) void upload(files);
            }}
          />
          <Button
            icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
            disabled={offline || uploading}
            disabledReason={offline ? 'Notes cannot be changed offline.' : undefined}
            onClick={() => input.current?.click()}
          >
            Attach PDF
          </Button>
        </div>
      ) : null}
    </>
  );
}

/**
 * Issue 624: the section of a saved copy. The notes are never kept on the device, so it only says they are on their way,
 * or that they could not load: in the context column, or as its row under 1180 when `open` and `onToggle` are given.
 */
export function PreacherNotesLoading(row: { failed?: boolean; open?: boolean; onToggle?: () => void }) {
  const words = row.failed ? 'Could not load' : 'Loading';
  const loading = (
    <p className="v3-small v3-muted v3-ws-loading">
      {/* The spinner's place stays when it goes, so nothing moves. */}
      {row.failed ? <span className="v3-ic-s v3-rs-nospin" aria-hidden="true" /> : <Spinner />} {words}
    </p>
  );
  if (row.onToggle) {
    return (
      <Disclosure icon={<LockClosedIcon aria-hidden="true" className="v3-ic" />} title="Preacher notes" summary={words} open={Boolean(row.open)} onToggle={row.onToggle}>
        {loading}
      </Disclosure>
    );
  }
  return (
    <section className="v3-ctx" aria-label="Preacher notes">
      <h2>
        <LockClosedIcon aria-hidden="true" className="v3-ic" /> Preacher notes <span className="v3-n">Restricted</span>
      </h2>
      {loading}
    </section>
  );
}

/** Preacher notes in the 1180+ context column. Never part of a share or PDF. */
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
