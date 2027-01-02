/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { useMemo, useState } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import { keepingDevice, notStored } from '@/v3/bulk/__fixtures__/harness';
import type { DraftDevice } from '@/v3/draft/device/store';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { SongDetailsContext } from '@/v3/actions/songDetails';
import { MotionProvider } from '@/v3/motion';
import { ActivityEditor } from '../ActivityEditor';
import { EditorDraftContext, type EditorDraft } from '../draftContext';
import { useActivityEditing, type UseActivityEditingOptions } from '../useActivityEditing';

// A loaded runner can take past the 1 s default for debounced saves and searches (250 ms) to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('../styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const PAOLO = { personId: 2, displayName: 'Paolo Reyes', changedAt: '' };
const SERVICES = { searchPeople: async () => [], searchSongs: async () => [] };

type Send = jest.Mock<Promise<SaveDraftResult>, [SaveDraftInput]>;

/** The draft's Save, recorded: everything it carries is stored. */
const storing = (): Send => jest.fn(async (input: SaveDraftInput) => stored(input));
/** A Save that is answered when `release` is called. */
function deferredSend() {
  const pending: Array<() => void> = [];
  const send: Send = jest.fn((input: SaveDraftInput) => new Promise<SaveDraftResult>((resolve) => void pending.push(() => resolve(stored(input)))));
  const release = async () => {
    await act(async () => {
      pending.splice(0).forEach((go) => go());
    });
  };
  return { send, release };
}
/** The write of a step of Undo. Typing and Save never use it. */
const fieldSave = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
beforeEach(() => fieldSave.mockClear());

/** The answer that someone else saved this field too. */
const theirsSaved = (field: string, yours: string, theirs: string): SaveDraftResult => ({
  status: 'review',
  items: [],
  conflicts: [{ target: { kind: 'field', itemId: ACT.sermon, field }, itemId: ACT.sermon, kind: 'value', field, yours, theirs, by: PAOLO }],
  newIds: {},
  changes: [],
  history: { recorded: false, reason: 'unchanged' },
});

function Harness({
  send = storing(),
  initial,
  offline = false,
  services = SERVICES,
  plan: given,
  device,
}: {
  device?: DraftDevice;
  send?: Send;
  initial?: UseActivityEditingOptions['initial'];
  offline?: boolean;
  services?: UseActivityEditingOptions['services'];
  plan?: ServicePlan;
}) {
  const fallback = useMemo(() => fixturePlan({ canEdit: true }), []);
  const plan = given ?? fallback;
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const [draft] = useState<DraftHost>(() => ({ identity: device ? { personId: 4021, campus: 'MNL' } : null, device, tabs: null, send }));
  const editing = useActivityEditing({ plan, save: fieldSave, songs: FIXTURE_SONGS, savedAt: '9:46 AM', offline, initial, services, debounceMs: 10 });
  return (
    <ServiceWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun 13 Dec · Manila" songs={FIXTURE_SONGS} actions={actions} offline={offline} {...editing} draft={draft} />
  );
}

const editor = () => screen.getByRole('region', { name: 'Edit activity' });
const flow = () => screen.getByRole('list', { name: 'Service flow' });
const row = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M (?:\\d+ min|\\d+:\\d{2}) ${title}`) });
const chip = () => document.querySelector('.v3-svc-tools .v3-sync') as HTMLElement;
const button = (name: string) => within(editor()).getByRole('button', { name });
const save = () => fireEvent.click(button('Save'));
const type = (label: string, value: string) => fireEvent.change(within(editor()).getByLabelText(label), { target: { value } });
const closed = () => waitFor(() => expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument());
/** Longer than the field save's pause, so a send of its own would have left. */
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

describe('activity editor', () => {
  it('opens from Edit with every field, Cancel and a Save that is off until something changed', () => {
    render(<Harness />);
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = editor();
    expect(within(panel).getByRole('heading', { name: 'Edit activity' })).toHaveFocus();
    expect(within(panel).queryByText('Changes save as you type.')).not.toBeInTheDocument();
    expect(within(panel).getByLabelText('Title')).toHaveValue('Sermon');
    expect(within(panel).getByLabelText('Duration')).toHaveValue('45');
    expect(within(panel).getByText('Ptr. Noel Aquino')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add person' })).toBeInTheDocument();
    expect(within(panel).getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add song' })).toBeInTheDocument();
    for (const note of ['Main instrument', 'LED / Live screens', 'Overlay / Broadcast', 'Lighting', 'Audio']) {
      expect(within(panel).getByText(note)).toBeInTheDocument();
    }
    expect(button('Cancel')).toBeEnabled();
    expect(button('Save')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^publish/i })).not.toBeInTheDocument();
  });

  it('starts a text field afresh for the next activity, also where both read the same (runsheet 542)', async () => {
    const base = fixturePlan({ canEdit: true });
    const activities = base.activities.map((one) => ({ ...one, teamNotes: one.teamNotes.map((note) => (note.key === 'AUDIO' ? { ...note, value: 'Headset 1' } : note)) }));
    render(<Harness plan={{ ...base, activities }} />);
    const audio = async () => (await within(editor()).findByRole('textbox', { name: 'Audio' })) as HTMLElement & { editor: Editor };
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const first = (await audio()).editor;
    // A space, which the draft does not count, so nothing asks before the other activity opens.
    act(() => first.view.dispatch(first.state.tr.insertText(' ', first.state.doc.content.size - 1)));
    expect(first.getHTML()).toBe('<p>Headset 1 </p>');

    fireEvent.click(row('Ministry Time and Salvation Altar Call'));
    fireEvent.click(within(flow()).getAllByRole('button', { name: 'Edit' }).at(-1)!);
    const next = await audio();
    expect(next.textContent).toBe('Headset 1');
    expect(next.editor.can().undo()).toBe(false);
  });

  it('marks what people type (title, duration, details and every team note) for Inter, and nothing else', () => {
    render(<Harness />);
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = editor();
    expect(within(panel).getByLabelText('Title')).toHaveClass('v3-ed-type');
    expect(within(panel).getByLabelText('Duration')).toHaveClass('v3-ed-type');
    const fields = panel.querySelectorAll('.v3-rte');
    // The details field and the five team notes.
    expect(fields).toHaveLength(6);
    fields.forEach((field) => expect(field).toHaveClass('v3-ed-type'));
    // Only the typed content: labels and the editor's buttons keep the UI font.
    expect(panel.querySelectorAll('.v3-ed-type')).toHaveLength(8);
  });

  it('keeps the typed title in the draft, and reads Saved only after the server answers the Save', async () => {
    const { send, release } = deferredSend();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Sermon & response ');
    // The draft keeps the trailing space while typing; the row behind stays as stored.
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon & response ');
    expect(row('Sermon')).toBeInTheDocument();
    expect(chip()).toHaveTextContent('1 not saved');
    await pause();
    expect(send).not.toHaveBeenCalled();
    expect(fieldSave).not.toHaveBeenCalled();

    save();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].fields).toEqual([{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon &amp; response ' }]);
    expect(chip()).toHaveTextContent('Saving');
    expect(chip()).not.toHaveTextContent('Saved');

    await release();
    await closed();
    expect(chip()).toHaveTextContent('Saved');
    expect(row('Sermon & response')).toBeInTheDocument();
  });

  it('shows the duration ripple in place, and moves later activities in the timeline at Save', async () => {
    const send = storing();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    const panel = editor();
    fireEvent.click(button('One minute longer'));
    fireEvent.click(button('One minute longer'));
    expect(within(panel).getByLabelText('Duration')).toHaveValue('47');
    expect(panel).toHaveTextContent('Starts 9:44 AM, ends 10:31 AM. Start time follows the activities before it.');
    expect(panel).toHaveTextContent('The 2 activities after this move 2 min later. Planned end is now 10:48 AM.');
    expect(row('Ministry Time and Salvation Altar Call')).toHaveTextContent('10:29 AM');

    type('Duration', '40');
    expect(panel).toHaveTextContent('The 2 activities after this move 5 min earlier. Planned end is now 10:41 AM.');
    // Typing something that is not a number says why, and Save goes to it and sends nothing.
    type('Duration', 'ab');
    expect(within(panel).getByText('Enter minutes, or minutes and seconds like 3:17, up to 1440 minutes.')).toBeInTheDocument();
    save();
    expect(within(panel).getByLabelText('Duration')).toHaveFocus();
    await pause();
    expect(send).not.toHaveBeenCalled();

    type('Duration', '40');
    save();
    await closed();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].fields).toEqual([{ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '40' }]);
    expect(row('Sermon')).toHaveTextContent('40 min');
    expect(row('Ministry Time and Salvation Altar Call')).toHaveTextContent('10:24 AM');
    expect(screen.getByText('Planned end 10:41 AM')).toBeInTheDocument();
  });

  it('takes seconds as "45:30", shows them, rounds the clock and keeps them when stepping (issue 355)', async () => {
    const send = storing();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    const panel = editor();
    const input = within(panel).getByLabelText('Duration');
    type('Duration', '45:30');
    expect(input).not.toHaveAttribute('aria-invalid');
    // 9:44 AM + 45:30 ends 10:29:30 AM, shown as 10:30 AM; later activities move 30 s.
    expect(panel).toHaveTextContent('Starts 9:44 AM, ends 10:30 AM.');
    expect(panel).toHaveTextContent('The 2 activities after this move 30 s later. Planned end is now 10:47 AM.');

    fireEvent.click(button('One minute longer'));
    expect(input).toHaveValue('46:30');
    fireEvent.click(button('One minute shorter'));
    fireEvent.click(button('One minute shorter'));
    expect(input).toHaveValue('44:30');

    type('Duration', '45:60');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    type('Duration', '45:30');
    expect(send).not.toHaveBeenCalled();
    save();
    await closed();
    expect(send.mock.calls[0][0].fields).toEqual([{ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '45.500000' }]);
    expect(row('Sermon')).toHaveAccessibleName(/^9:44 AM 45:30 Sermon/);
  });

  it('keeps a cleared duration in its box, and Save goes to it and sends nothing', async () => {
    const send = storing();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    const input = within(editor()).getByLabelText('Duration');
    type('Duration', '47');
    type('Duration', '');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(chip()).toHaveTextContent('1 not saved');
    fireEvent.blur(input);
    expect(input).toHaveValue('');
    save();
    expect(input).toHaveFocus();
    await pause();
    expect(send).not.toHaveBeenCalled();
    expect(fieldSave).not.toHaveBeenCalled();
    expect(row('Sermon')).toHaveTextContent('45 min');
  });

  it('asks on Escape with the duration cleared, and Discard sends nothing', async () => {
    const send = storing();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Duration', '47');
    type('Duration', '');
    fireEvent.keyDown(within(editor()).getByLabelText('Duration'), { key: 'Escape' });
    expect(editor()).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save changes to Sermon?' })).getByRole('button', { name: 'Discard' }));
    await closed();
    await pause();
    expect(send).not.toHaveBeenCalled();
    expect(fieldSave).not.toHaveBeenCalled();
    expect(row('Sermon')).toHaveTextContent('45 min');
  });

  it('holds the fields while a Save is on its way, and does not read Saved until it is answered', async () => {
    const { send, release } = deferredSend();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Duration', '47');
    save();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(editor().querySelector('.v3-ed-b')).toHaveAttribute('inert');
    expect(chip()).toHaveTextContent('Saving');
    expect(chip()).not.toHaveTextContent('Saved');
    await release();
    await closed();
    expect(chip()).toHaveTextContent('Saved');
    expect(row('Sermon')).toHaveTextContent('47 min');
  });

  it('says Not saved and offers no Try again after a Save from a tab older than the app (issue 795)', async () => {
    const send = storing();
    send.mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Message');
    save();
    await waitFor(() => expect(within(editor()).getByRole('alert')).toHaveTextContent('Not saved, reload the page first.'));
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Message');
    expect(within(editor()).getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(within(editor()).queryByRole('button', { name: 'Try again' })).toBeNull();
    resetAppUpdateForTests();
  });

  it('marks a field a Save did not store Not saved, keeps the editor open and sends it again on Try again', async () => {
    const send = notStored();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Message');
    save();
    await waitFor(() => expect(within(editor()).getByRole('alert')).toHaveTextContent('Could not save. Your changes are still here.'));
    expect(within(editor()).getByText('Not saved')).toBeInTheDocument();
    expect(chip()).toHaveTextContent('1 not saved');
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Message');

    send.mockImplementation(async (input) => stored(input));
    fireEvent.click(button('Try again'));
    await closed();
    expect(send).toHaveBeenCalledTimes(2);
    expect(chip()).toHaveTextContent('Saved');
    expect(row('Message')).toBeInTheDocument();
  });

  it('shows their value under the field; Use theirs takes it without sending, nothing is overwritten silently', async () => {
    const send = storing().mockResolvedValue(theirsSaved('ACTIVITYTITLE', 'Sermon part 3', 'Message'));
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Sermon part 3');
    save();
    const note = await within(editor()).findByRole('alert');
    expect(note).toHaveTextContent('Paolo Reyes saved Title while you were editing. Yours is not saved.');
    expect(note).toHaveTextContent('Paolo’s: Message');
    expect(chip()).toHaveTextContent('1 to review');
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon part 3');

    fireEvent.click(within(note).getByRole('button', { name: 'Use Paolo’s' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Message');
    await pause();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('Use theirs on a song Rock holds as malformed text shows no song', async () => {
    const send = storing().mockResolvedValue(theirsSaved('SONGITEMID', '12', 'not-a-song'));
    const services = { ...SERVICES, searchSongs: async () => [{ id: 12, title: 'Way Maker', key: 'C' }] };
    render(<Harness send={send} services={services} initial={{ editingId: ACT.sermon }} />);
    fireEvent.click(button('Add song'));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Way' } });
    const found = await within(editor()).findByRole('button', { name: /Way Maker/ });
    expect(within(found).getByText('Original key C')).toBeInTheDocument();
    fireEvent.click(found);
    save();
    const note = await within(editor()).findByRole('alert');
    expect(send.mock.calls[0][0].fields).toEqual([{ itemId: ACT.sermon, field: 'SONGITEMID', baseValue: '', value: '12' }]);
    fireEvent.click(within(note).getByRole('button', { name: 'Use Paolo’s' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(editor()).queryByText('Song from the library')).not.toBeInTheDocument();
    expect(within(editor()).queryByRole('button', { name: /^Remove (Song from the library|Way Maker)$/ })).not.toBeInTheDocument();
    expect(button('Add song')).toBeInTheDocument();
  });

  it('after a reload shows my saved title, a later revert by someone else shows instead of my value', async () => {
    const send = storing();
    const original = fixturePlan({ canEdit: true });
    const withTitle = (title: string): ServicePlan => ({
      ...original,
      activities: original.activities.map((a) => (a.id === ACT.sermon ? { ...a, title, titleText: title } : a)),
    });
    const { rerender } = render(<Harness send={send} plan={original} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Message');
    save();
    await closed();

    rerender(<Harness send={send} plan={withTitle('Message')} initial={{ editingId: ACT.sermon }} />);
    expect(row('Message')).toBeInTheDocument();
    // Paolo sets it back to the title first loaded.
    rerender(<Harness send={send} plan={withTitle('Sermon')} initial={{ editingId: ACT.sermon }} />);
    expect(row('Sermon')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
    expect(fieldSave).not.toHaveBeenCalled();
  });

  it('the same read handed over again keeps the title a Save stored', async () => {
    const send = storing();
    const original = fixturePlan({ canEdit: true });
    const { rerender } = render(<Harness send={send} plan={original} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Message');
    save();
    await closed();
    rerender(<Harness send={send} plan={{ ...original }} initial={{ editingId: ACT.sermon }} />);
    expect(row('Message')).toBeInTheDocument();
    // The draft stands on what was stored too, not on the read it was handed again.
    fireEvent.click(row('Message'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Message');
  });

  it('Keep mine sends my text over theirs on purpose, at the next Save', async () => {
    const send = storing().mockResolvedValueOnce(theirsSaved('ACTIVITYTITLE', 'Sermon part 3', 'Message'));
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', 'Sermon part 3');
    save();
    fireEvent.click(within(await within(editor()).findByRole('alert')).getByRole('button', { name: 'Keep mine' }));
    await pause();
    expect(send).toHaveBeenCalledTimes(1);
    save();
    await closed();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].fields).toEqual([expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Message', value: 'Sermon part 3' })]);
    expect(chip()).toHaveTextContent('Saved');
  });

  it('requires a title and does not send an empty one', async () => {
    const send = storing();
    render(<Harness send={send} initial={{ editingId: ACT.sermon }} />);
    type('Title', '   ');
    expect(within(editor()).getByText('Give the activity a title so others can find it.')).toBeInTheDocument();
    expect(within(editor()).getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
    expect(chip()).toHaveTextContent('1 not saved');
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    save();
    expect(within(editor()).getByLabelText('Title')).toHaveFocus();
    await pause();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps editing offline with Save off, and says the changes are kept on this device', async () => {
    const send = storing();
    render(<Harness send={send} offline initial={{ editingId: ACT.sermon }} device={keepingDevice()} />);
    // Nothing is changed before the device copy has been read.
    await pause();
    fireEvent.click(button('One minute longer'));
    expect(within(editor()).getByText('Changed')).toBeInTheDocument();
    await waitFor(() => expect(within(editor()).getByText('Offline. Kept on this device.')).toBeInTheDocument());
    expect(chip()).toHaveTextContent('Offline');
    expect(button('Add person')).toBeDisabled();
    expect(button('Save')).toBeDisabled();
    await pause();
    expect(send).not.toHaveBeenCalled();
    expect(fieldSave).not.toHaveBeenCalled();
  });

  it('removes a person and adds one from the Rock search, and Save sends the people column once', async () => {
    const send = storing();
    const searchPeople = jest.fn(async (q: string) => [{ id: 7, name: `${q} Lopez` }]);
    render(<Harness send={send} services={{ searchPeople }} initial={{ editingId: ACT.sermon }} />);
    fireEvent.click(button('Remove Ptr. Noel Aquino'));
    fireEvent.click(button('Add person'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search people in Rock' }), { target: { value: 'Ana' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Ana Lopez' }, { timeout: 15_000 }));
    expect(searchPeople).toHaveBeenCalledWith('Ana');
    expect(within(editor()).getByText('Ana Lopez')).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    save();
    await closed();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].fields).toEqual([{ itemId: ACT.sermon, field: 'PLATFORM', baseValue: 'Ptr. Noel Aquino', value: 'Ana Lopez' }]);
    expect(row('Sermon')).toHaveTextContent('Ana Lopez');
  }, 60_000);

  it('closes the people search with the button that opened it', () => {
    render(<Harness initial={{ editingId: ACT.sermon }} />);
    const add = button('Add person');
    fireEvent.mouseDown(add);
    fireEvent.click(add);
    expect(screen.getByRole('dialog', { name: 'Search people in Rock' })).toBeInTheDocument();
    fireEvent.mouseDown(add);
    fireEvent.click(add);
    expect(screen.queryByRole('dialog', { name: 'Search people in Rock' })).not.toBeInTheDocument();
  });

  it('closes with Escape when nothing changed, and returns focus to the activity', () => {
    render(<Harness />);
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.keyDown(within(editor()).getByLabelText('Title'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    expect(row('Sermon')).toHaveFocus();
  });

  it('G4: resets the other-service key offer when the open editor switches to another row with the same song', async () => {
    const plan = fixturePlan({ canEdit: true });
    const base = plan.activities[0];
    const rowA = { ...base, id: 101, title: '<p>Opening Song</p>', titleText: 'Opening Song', songItemId: 555, songKeys: 'Bb', fields: { ...base.fields, ACTIVITYTITLE: '<p>Opening Song</p>', SONGITEMID: '555', SONGKEYS: 'Bb' } };
    const rowB = { ...base, id: 102, title: '<p>Closing Song</p>', titleText: 'Closing Song', songItemId: 555, songKeys: 'Bb', fields: { ...base.fields, ACTIVITYTITLE: '<p>Closing Song</p>', SONGITEMID: '555', SONGKEYS: 'Bb' } };
    const target = { channelId: 2293, time: '4PM', itemId: 901, songItemId: 555, currentKeys: 'G' };
    const makeDraft = (rows: ServicePlan['activities']): EditorDraft => ({
      rows,
      songs: [{ id: 555, title: 'Paper Lantern Road', key: 'G' }],
      songKeysEnabled: true,
      isNew: false,
      ready: true,
      dirty: false,
      saving: false,
      blocked: false,
      offline: false,
      kept: false,
      failure: null,
      review: null,
      set: () => undefined,
      changed: () => false,
      notSaved: () => false,
      invalid: () => undefined,
      conflict: () => null,
      onSongPicked: () => undefined,
      otherServiceKeyTargets: () => [target],
      applyKeyToOtherService: jest.fn(async () => ({ ok: true as const })),
      save: async () => true,
      cancel: () => undefined,
      ask: (go) => go(),
    });

    const { rerender } = render(
      <MotionProvider>
        <EditorDraftContext.Provider value={makeDraft([rowA, rowB])}>
          <ActivityEditor activity={rowA} plan={plan} onClose={() => undefined} />
        </EditorDraftContext.Provider>
      </MotionProvider>,
    );
    fireEvent.click(within(editor()).getByRole('button', { name: 'Also set for 4PM, now G' }));
    await waitFor(() => expect(within(editor()).getByRole('status')).toHaveTextContent('Set for 4PM'));

    rerender(
      <MotionProvider>
        <EditorDraftContext.Provider value={makeDraft([rowA, rowB])}>
          <ActivityEditor activity={rowB} plan={plan} onClose={() => undefined} />
        </EditorDraftContext.Provider>
      </MotionProvider>,
    );
    expect(within(editor()).queryByRole('status')).not.toBeInTheDocument();
    expect(within(editor()).getByRole('button', { name: 'Also set for 4PM, now G' })).toBeInTheDocument();
  });
});

describe('Issue 251: the song line shows the key and a visible edit button', () => {
  const LONG = 'Glass River Hymn Through The Long Quiet Evening Service';
  function open({ titleText, songKeys = '', offline = false, search = true, songId = 555, enabled = true, pickedId = 12 }: { titleText: string; songKeys?: string; offline?: boolean; search?: boolean; songId?: number | null; enabled?: boolean; pickedId?: number }) {
    const plan = fixturePlan({ canEdit: true });
    const base = plan.activities[0];
    const activity = {
      ...base,
      id: 101,
      title: `<p>${titleText}</p>`,
      titleText,
      songItemId: songId,
      songKeys,
      fields: { ...base.fields, ACTIVITYTITLE: `<p>${titleText}</p>`, SONGITEMID: songId == null ? '' : String(songId), SONGKEYS: songKeys },
    };
    const set = jest.fn();
    const setMany = jest.fn();
    const openSong = jest.fn();
    const searchSongs = jest.fn(async () => [{ id: pickedId, title: 'Cedar Field Morning', key: 'C' }]);
    const draft: EditorDraft = {
      rows: [activity],
      songs: songId == null ? [] : [{ id: 555, title: LONG, key: 'G' }],
      songKeysEnabled: enabled,
      isNew: false,
      ready: true,
      dirty: false,
      saving: false,
      blocked: false,
      offline,
      kept: false,
      failure: null,
      review: null,
      set,
      setMany,
      changed: () => false,
      notSaved: () => false,
      invalid: () => undefined,
      conflict: () => null,
      onSongPicked: () => undefined,
      save: async () => true,
      cancel: () => undefined,
      ask: (go) => go(),
    };
    render(
      <MotionProvider>
        <SongDetailsContext.Provider value={openSong}>
          <EditorDraftContext.Provider value={draft}>
            <ActivityEditor activity={activity} plan={plan} services={search ? { ...SERVICES, searchSongs } : undefined} onClose={() => undefined} />
          </EditorDraftContext.Provider>
        </SongDetailsContext.Provider>
      </MotionProvider>,
    );
    return { set, setMany, searchSongs, openSong };
  }
  const line = () => editor().querySelector<HTMLElement>('.v3-ed-songs li')!;
  const pencil = () => within(line()).getByRole('button', { name: `Change song ${LONG}` });
  const nameButton = () => within(line()).getByRole('button', { name: `Song details ${LONG}` });
  const searchBox = () => within(editor()).queryByRole('searchbox', { name: 'Search the song library' });
  const tap = (el: HTMLElement) => {
    fireEvent.mouseDown(el);
    fireEvent.click(el);
  };

  it('reads name, original key, key selector, edit, cross, with the keys of the title on the selector', () => {
    open({ titleText: 'I Found Joy (Bb-B)' });
    const names = within(line()).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(nameButton()).toHaveTextContent(`${LONG}Original key G`);
    expect(nameButton()).toHaveAccessibleDescription('Original key G');
    expect(names).toEqual([`Song details ${LONG}`, `Change key Bb-B for ${LONG}`, `Change song ${LONG}`, `Remove ${LONG}`]);
    expect(within(line()).getByRole('button', { name: `Change key Bb-B for ${LONG}` })).toHaveTextContent('Bb-B');
  });

  it('reads Set key on the selector when neither the title nor the service holds a key', () => {
    open({ titleText: 'I Found Joy' });
    expect(within(line()).getByRole('button', { name: `Set key for ${LONG}` })).toHaveTextContent('Set key');
    expect(pencil()).toBeEnabled();
  });

  it('opens the song search from the edit button, picks a song, and the name opens the details instead', async () => {
    const { set, setMany, openSong } = open({ titleText: 'I Found Joy', songKeys: 'Bb-B' });
    tap(pencil());
    expect(pencil()).toHaveAttribute('aria-expanded', 'true');
    expect(searchBox()).toBeInTheDocument();
    fireEvent.click(await within(editor()).findByRole('button', { name: /Cedar Field Morning/ }));
    expect(searchBox()).not.toBeInTheDocument();
    expect(set.mock.calls.some((call) => JSON.stringify(call).includes('12'))).toBe(true);

    set.mockClear();
    setMany.mockClear();
    tap(nameButton());
    expect(searchBox()).not.toBeInTheDocument();
    expect(openSong).toHaveBeenCalledWith({ id: 555, title: LONG, key: 'G', activityTitle: 'I Found Joy', songKeys: 'Bb-B' });
    expect(set).not.toHaveBeenCalled();
    expect(setMany).not.toHaveBeenCalled();
  });

  it('picking a different song groups the song with removal of its old title key', async () => {
    const { setMany } = open({ titleText: 'I Found Joy (Reprise) (Bb-B)' });
    tap(pencil());
    fireEvent.click(await within(editor()).findByRole('button', { name: /Cedar Field Morning/ }));
    expect(setMany).toHaveBeenCalledWith([['SONGITEMID', '12'], ['ACTIVITYTITLE', '<p>I Found Joy (Reprise)</p>']]);
  });

  it.each([
    ['new link', null, true, '', 12],
    ['same song', 555, true, '', 555],
    ['feature disabled', 555, false, '', 12],
    ['stored key', 555, true, 'D', 12],
  ])('editor: %s leaves the title intact', async (_label, songId, enabled, songKeys, pickedId) => {
    const { set, setMany } = open({ titleText: 'I Found Joy (C)', songId, enabled, songKeys, pickedId });
    if (songId == null) tap(within(editor()).getByRole('button', { name: 'Add song' }));
    else tap(pencil());
    fireEvent.click(await within(editor()).findByRole('button', { name: /Cedar Field Morning/ }));
    expect(setMany).not.toHaveBeenCalled();
    expect(set.mock.calls.some(([field]) => field === 'ACTIVITYTITLE')).toBe(false);
  });

  it('removing a song leaves the title key intact', () => {
    const { set, setMany } = open({ titleText: 'I Found Joy (C)' });
    fireEvent.click(within(line()).getByRole('button', { name: `Remove ${LONG}` }));
    expect(set).toHaveBeenCalledWith('SONGITEMID', '');
    expect(set.mock.calls.some(([field]) => field === 'ACTIVITYTITLE')).toBe(false);
    expect(setMany).not.toHaveBeenCalled();
  });

  it('closes on a second press of the edit button, and Escape gives it the focus back', () => {
    open({ titleText: 'I Found Joy' });
    tap(pencil());
    tap(pencil());
    expect(searchBox()).not.toBeInTheDocument();
    tap(pencil());
    fireEvent.keyDown(searchBox()!, { key: 'Escape' });
    expect(pencil()).toHaveFocus();
  });

  it('offline the edit button is off like the cross, and without a song search there is none', () => {
    open({ titleText: 'I Found Joy', offline: true });
    expect(pencil()).toBeDisabled();
    expect(nameButton()).toBeEnabled();
    expect(within(line()).getByRole('button', { name: `Remove ${LONG}` })).toBeDisabled();
  });

  it('shows no edit button when the editor has no song search', () => {
    open({ titleText: 'I Found Joy', search: false });
    expect(within(line()).queryByRole('button', { name: /^Change song/ })).not.toBeInTheDocument();
  });
});
