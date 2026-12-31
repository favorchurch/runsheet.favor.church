import { fireEvent, render, screen, within, act } from '@testing-library/react';
import { useCallback, useMemo, useState } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { draftSend } from '@/v3/bulk/__fixtures__/harness';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { Menu } from '@/v3/ui';
import { fixtureActions } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ServiceActionsHost } from '../ServiceActions';
import { copyFromServer, type CopyFromServer } from './copyFromServer';
import { FIXTURE_NOW } from './data';

/* For Jest only (it imports the test library): the workspace with copying in, over the made-up Rock. */

export interface CopyHarnessProps {
  server: CopyFromServer;
  offline?: boolean;
  send?: (input: SaveDraftInput) => Promise<SaveDraftResult>;
  /** When a reload lands: at once, unless a test holds it. */
  reload?: (land: () => void) => void;
}

const atOnce = (land: () => void) => land();

export function CopyHarness({ server, offline = false, send, reload = atOnce }: CopyHarnessProps) {
  const [plan, setPlan] = useState(server.plan);
  const actions = useMemo(() => ({
    ...fixtureActions(plan),
    deleteActivity: ({ itemId, baseFields }: { itemId: number; baseFields?: Record<string, string> }) => server.client.remove(itemId, baseFields),
    restoreActivity: server.client.restore,
    refresh: () => reload(() => setPlan(server.plan())),
  }), [plan, server, reload]);
  const editing = useActivityEditing({ plan, save: async (request) => server.client.save({ ...request, baseValue: request.baseValue ?? '', restoring: true }), initial: { layout: 'timeline' }, offline, debounceMs: 10 });
  const draft = useMemo(() => ({ identity: null, tabs: null, send: send ?? draftSend() }), [send]);
  const [unsaved, setUnsaved] = useState(false);
  const onDraftChange = useCallback((open: boolean) => setUnsaved(open), []);
  return (
    <ServiceActionsHost plan={plan} api={server.api} now={FIXTURE_NOW} offline={offline} unsaved={unsaved}>
      {(parts) => (
        <>
          <Menu label="Service menu" trigger="Menu" items={parts.moreItems} />
          <ServiceWorkspace
            plan={plan}
            title="Sunday Service"
            sub="Sun 13 Dec"
            offline={offline}
            actions={actions}
            {...editing}
            draft={draft}
            onDraftChange={onDraftChange}
            copied={parts.copied}
            copyUndo={server.client}
          />
        </>
      )}
    </ServiceActionsHost>
  );
}

export function renderCopy(props: Partial<CopyHarnessProps> = {}) {
  const server = props.server ?? copyFromServer();
  const view = render(<CopyHarness {...props} server={server} />);
  return { server, ...view, again: (next: Partial<CopyHarnessProps>) => view.rerender(<CopyHarness {...props} {...next} server={server} />) };
}

/** Lets the sheet's reads and writes land. */
export const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

export const press = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

export const COPY_FROM = 'Copy rows from another service';
export const sheet = () => screen.getByRole('dialog', { name: COPY_FROM });
export const inSheet = () => within(sheet());
export const tick = (name: RegExp) => press(inSheet().getByRole('checkbox', { name }));
export const pressButton = async (name: string) => press(await inSheet().findByRole('button', { name }));

export async function openCopy(menu = 'Service menu') {
  await press(screen.getByRole('button', { name: menu }));
  await press(screen.getByRole('menuitem', { name: COPY_FROM }));
}

/** Menu, then 6 December: stops at the rows. */
export async function chooseSource(menu?: string) {
  await openCopy(menu);
  await press(await inSheet().findByRole('button', { name: /9:00 AM · Sun 6 Dec/ }));
  await inSheet().findByRole('checkbox', { name: /All 15 rows/ });
}

/** To the preview, with these rows ticked. */
export async function preview(rows: readonly string[], menu?: string) {
  await chooseSource(menu);
  for (const row of rows) await tick(new RegExp(`#\\d+ ${row}`));
  await pressButton('Preview copy');
}

/** The whole copy, to the last press. */
export async function copyIn(rows: readonly string[], replace: readonly string[] = [], menu?: string) {
  await preview(rows, menu);
  for (const field of replace) await tick(new RegExp(`Replace ${field}`));
  await pressButton('Copy rows');
  await settle();
}

export const toast = (words: string | RegExp) => screen.getByText(words).closest('.v3-toast') as HTMLElement;
export const toastUndo = async (words: string | RegExp) => {
  await press(within(toast(words)).getByRole('button', { name: 'Undo' }));
  await settle();
};

/** What the runsheet holds, row by row, without its ids. */
export const contents = (server: CopyFromServer) =>
  server.plan().activities.map((row) => ({ title: row.titleText, fields: Object.fromEntries(Object.entries(row.fields).filter(([, value]) => value !== '')) }));
