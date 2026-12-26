/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { editor, expand, openEditorOn, press, rowOf, stored } from '../__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace } from '../ServiceWorkspace';
import type { DraftHost } from '../cardsDraft/useCardsDraft';

/* Runsheet 542: between a Save and the next read of the plan, a row shows the song it now holds. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const READ = { id: '12', title: 'Way Maker', key: 'C' };
const OTHER = { id: 77, title: 'Oceans', key: 'D' };
const SERVICES = { searchPeople: async () => [], searchSongs: async () => [OTHER] };

/** The plan as read: the Sermon holds Way Maker. */
function readPlan(): ServicePlan {
  const plan = fixturePlan({ canEdit: true });
  return { ...plan, activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, songItemId: 12 } : a)) };
}
const SONGS = { [ACT.sermon]: [READ] };

function Harness({ send }: { send: DraftHost['send'] }) {
  const plan = useMemo(readPlan, []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const save = async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false, reason: 'unchanged' } });
  const editing = useActivityEditing({ plan, save, songs: SONGS, services: SERVICES });
  const draft = useMemo<DraftHost>(() => ({ identity: null, tabs: null, send }), [send]);
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" actions={actions} offline={false} {...editing} draft={draft} />;
}

const setup = () => {
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  render(<Harness send={send} />);
  return send;
};
const sermon = () => {
  expand('Sermon');
  return rowOf('Sermon');
};
const save = async () => {
  await act(async () => {
    press('Save');
  });
  await waitFor(() => expect(editor()).toBeNull());
};
const removeRead = () => fireEvent.click(within(editor()!).getByRole('button', { name: 'Remove Way Maker' }));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('does not show a removed song again after Save', async () => {
  const send = setup();
  expect(sermon()).toHaveTextContent('Way Maker');
  openEditorOn('Sermon');
  removeRead();
  await save();
  expect(send).toHaveBeenCalledTimes(1);
  expect(sermon()).not.toHaveTextContent('Way Maker');

  openEditorOn('Sermon');
  expect(within(editor()!).queryByRole('button', { name: 'Remove Way Maker' })).toBeNull();
  expect(within(editor()!).getByRole('button', { name: 'Add song' })).toBeInTheDocument();
});

it('names a replaced song after Save, in Cards and in the Table', async () => {
  setup();
  openEditorOn('Sermon');
  removeRead();
  fireEvent.click(within(editor()!).getByRole('button', { name: 'Add song' }));
  fireEvent.change(within(editor()!).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Oce' } });
  fireEvent.click(await within(editor()!).findByRole('button', { name: /Oceans/ }));
  await save();
  expect(sermon()).toHaveTextContent('Oceans');
  expect(sermon()).not.toHaveTextContent('Way Maker');

  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const table = screen.getByRole('table', { name: 'Table grid' });
  expect(table).toHaveTextContent('Oceans');
  expect(table).not.toHaveTextContent('Way Maker');
});
