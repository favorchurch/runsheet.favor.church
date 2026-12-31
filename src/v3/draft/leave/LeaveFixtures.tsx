'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useCellHistory } from '@/v3/bulk/useCellHistory';
import { AppShell, PageHeader } from '@/v3/shell';
import { Button, Dialog } from '@/v3/ui';
import { useViewParam } from '@/v3/workspace/useViewParam';
import type { WorkspaceViewName } from '@/v3/workspace/viewParam';
import { BackLink } from '@/v3/workspace/states';
import '@/v3/shell/shell.css';
import { useLeaveGuard, type LeaveQuestion } from './useLeaveGuard';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const HERE = '/dev/v3/S542-leave';
const OTHER = '/dev/v3/S542-leave-other';
/** What the screen did, kept past a full page load (sign out). */
export const LOG_KEY = 's542-leave-log';
const SAVE_MS = 600;

function log(what: 'save' | 'discard') {
  window.sessionStorage.setItem(LOG_KEY, [window.sessionStorage.getItem(LOG_KEY), what].filter(Boolean).join(','));
}

function question({ saving, keepEditing, discard, save }: LeaveQuestion) {
  return (
    <Dialog
      open
      onClose={keepEditing}
      title="Save changes?"
      footer={
        <>
          <Button onClick={keepEditing}>Keep editing</Button>
          <Button onClick={discard} disabled={saving}>
            Discard
          </Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving' : 'Save'}
          </Button>
        </>
      }
    >
      <p>They are not stored yet, and nobody else sees them.</p>
    </Dialog>
  );
}

function Editing() {
  const router = useRouter();
  const [stored, setStored] = useState('Welcome');
  const [title, setTitle] = useState('Welcome');
  const [fails, setFails] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [cell, setCell] = useState(false);
  const [view, setView] = useState<WorkspaceViewName>('timeline');
  useViewParam({
    current: { view, with: [] },
    bulkAvailable: true,
    compareAvailable: false,
    apply: (target) => setView(target.view),
    settling: false,
    onStep: () => false,
  });
  useCellHistory(cell, () => setCell(false));
  const guard = useLeaveGuard({
    dirty: title !== stored,
    save: () =>
      new Promise((resolve) => {
        window.setTimeout(() => {
          log('save');
          if (!fails) setStored(title);
          resolve(!fails);
        }, SAVE_MS);
      }),
    discard: () => {
      log('discard');
      setTitle(stored);
    },
    dialog: question,
  });

  return (
    <>
      <PageHeader title="Leave guard" sub={title !== stored ? 'Not saved yet.' : 'Saved'} />
      <div className="v3-page">
        <BackLink href={OTHER} />
        <p>
          <label>
            Title <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
        </p>
        <p data-testid="stored">Stored: {stored}</p>
        <p data-testid="view">View: {view}</p>
        <p>
          <label>
            <input type="checkbox" checked={fails} onChange={(event) => setFails(event.target.checked)} /> Saving fails
          </label>
        </p>
        <p>
          <Link href={OTHER}>Other page</Link>
        </p>
        <p>
          <Button onClick={() => router.push(OTHER)}>Go from code</Button>{' '}
          <Button onClick={() => setView(view === 'bulk' ? 'timeline' : 'bulk')}>{view === 'bulk' ? 'Cards' : 'Table'}</Button>{' '}
          <Button onClick={() => setSheet(true)}>Open a sheet</Button> <Button onClick={() => setCell(true)}>Open a cell</Button>
        </p>
        {cell ? <p>The cell is open.</p> : null}
        {/* Long enough to scroll at every width. */}
        {Array.from({ length: 60 }, (_, row) => (
          <p key={row}>Row {row + 1}</p>
        ))}
      </div>
      <Dialog open={sheet} onClose={() => setSheet(false)} title="A sheet">
        <p>Back closes this first.</p>
      </Dialog>
      {guard.dialog}
    </>
  );
}

export function LeaveScreenFixture() {
  return (
    <AppShell user={MARA} current="services">
      <Editing />
    </AppShell>
  );
}

export function LeaveOtherFixture() {
  return (
    <AppShell user={MARA} current="services">
      <PageHeader title="Other page" />
      <div className="v3-page">
        <p>
          <Link href={HERE}>To the editing page</Link>
        </p>
      </div>
    </AppShell>
  );
}
