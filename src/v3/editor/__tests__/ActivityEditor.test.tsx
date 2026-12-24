/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import type { SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { useActivityEditing, type UseActivityEditingOptions } from '../useActivityEditing';

// A loaded runner can take past the 1 s default for debounced saves and searches (250 ms) to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('../styles', () => ({}));

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const PAOLO = { personId: 2, displayName: 'Paolo Reyes', changedAt: '' };
const SERVICES = { searchPeople: async () => [], searchSongs: async () => [] };

type Reply = (request: FieldSaveRequest) => SaveFieldResult | Promise<SaveFieldResult>;

function deferredSave(reply: Reply = (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })) {
  const pending: Array<() => void> = [];
  const save = jest.fn(
    (request: FieldSaveRequest) =>
      new Promise<SaveFieldResult>((resolve) => {
        pending.push(() => resolve(reply(request)));
      }),
  );
  const release = async () => {
    await act(async () => {
      pending.splice(0).forEach((go) => go());
    });
  };
  return { save, release };
}

function Harness({
  save,
  initial,
  offline = false,
  services = SERVICES,
  plan: given,
}: {
  save: UseActivityEditingOptions['save'];
  initial?: UseActivityEditingOptions['initial'];
  offline?: boolean;
  services?: UseActivityEditingOptions['services'];
  plan?: ServicePlan;
}) {
  const fallback = useMemo(() => fixturePlan({ canEdit: true }), []);
  const plan = given ?? fallback;
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', offline, initial, services, debounceMs: 10 });
  return (
    <ServiceWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun 13 Dec · Manila" songs={FIXTURE_SONGS} actions={actions} offline={offline} {...editing} />
  );
}

const editor = () => screen.getByRole('region', { name: 'Edit activity' });
const flow = () => screen.getByRole('list', { name: 'Service flow' });
const row = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M (?:\\d+ min|\\d+:\\d{2}) ${title}`) });
const chip = () => document.querySelector('.v3-svc-tools .v3-sync') as HTMLElement;

describe('activity editor', () => {
  it('opens from Edit with every field and no Save or Publish button', () => {
    render(<Harness save={deferredSave().save} />);
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const panel = editor();
    expect(within(panel).getByRole('heading', { name: 'Edit activity' })).toHaveFocus();
    expect(within(panel).getByText('Changes save as you type.')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Title')).toHaveValue('Sermon');
    expect(within(panel).getByLabelText('Duration')).toHaveValue('45');
    expect(within(panel).getByText('Ptr. Noel Aquino')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add person' })).toBeInTheDocument();
    expect(within(panel).getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add song' })).toBeInTheDocument();
    for (const note of ['Main instrument', 'LED / Live screens', 'Overlay / Broadcast', 'Lighting', 'Audio']) {
      expect(within(panel).getByText(note)).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /^(save|publish)/i })).not.toBeInTheDocument();
  });

  it('marks what people type (title, duration, details and every team note) for Inter, and nothing else', () => {
    render(<Harness save={deferredSave().save} />);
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

  it('saves the title as typed, updates the timeline at once and reads Saved only after the server confirms', async () => {
    const { save, release } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon & response ' } });

    expect(row('Sermon & response')).toBeInTheDocument();
    expect(chip()).toHaveTextContent('Saving');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon &amp; response ' });
    expect(chip()).toHaveTextContent('Saving');
    expect(chip()).not.toHaveTextContent('Saved');
    // The draft keeps the trailing space while typing.
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon & response ');

    await release();
    expect(chip()).toHaveTextContent('Saved');
  });

  it('shows the duration ripple in place and moves later activities in the timeline immediately', async () => {
    const { save } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    const panel = editor();
    fireEvent.click(within(panel).getByRole('button', { name: 'One minute longer' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'One minute longer' }));
    expect(within(panel).getByLabelText('Duration')).toHaveValue('47');
    expect(panel).toHaveTextContent('Starts 9:44 AM, ends 10:31 AM. Start time follows the activities before it.');
    expect(panel).toHaveTextContent('The 2 activities after this move 2 min later. Planned end is now 10:48 AM.');
    expect(row('Ministry Time and Salvation Altar Call')).toHaveTextContent('10:31 AM');
    expect(screen.getByText('Planned end 10:48 AM')).toBeInTheDocument();

    fireEvent.change(within(panel).getByLabelText('Duration'), { target: { value: '40' } });
    expect(panel).toHaveTextContent('The 2 activities after this move 5 min earlier. Planned end is now 10:41 AM.');
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls.at(-1)?.[0]).toEqual({ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '40' });

    // Typing something that is not a number keeps the last good value and says why.
    fireEvent.change(within(panel).getByLabelText('Duration'), { target: { value: 'ab' } });
    expect(within(panel).getByText('Enter minutes, or minutes and seconds like 3:17, up to 1440 minutes.')).toBeInTheDocument();
    expect(row('Sermon')).toHaveTextContent('40 min');
  });

  it('takes seconds as "45:30", shows them, rounds the clock and keeps them when stepping (issue 355)', async () => {
    const { save } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    const panel = editor();
    const input = within(panel).getByLabelText('Duration');
    fireEvent.change(input, { target: { value: '45:30' } });
    expect(input).not.toHaveAttribute('aria-invalid');
    // 9:44 AM + 45:30 ends 10:29:30 AM, shown as 10:30 AM; later activities move 30 s.
    expect(panel).toHaveTextContent('Starts 9:44 AM, ends 10:30 AM.');
    expect(panel).toHaveTextContent('The 2 activities after this move 30 s later. Planned end is now 10:47 AM.');
    expect(row('Sermon')).toHaveAccessibleName(/^9:44 AM 45:30 Sermon/);
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls.at(-1)?.[0]).toEqual({ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '45.500000' });

    fireEvent.click(within(panel).getByRole('button', { name: 'One minute longer' }));
    expect(input).toHaveValue('46:30');
    fireEvent.click(within(panel).getByRole('button', { name: 'One minute shorter' }));
    fireEvent.click(within(panel).getByRole('button', { name: 'One minute shorter' }));
    expect(input).toHaveValue('44:30');

    fireEvent.change(input, { target: { value: '45:60' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(row('Sermon')).toHaveTextContent('44:30');
  });

  it('clearing the duration before it is sent cancels the save and keeps the last valid duration', async () => {
    const { save } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    const input = within(editor()).getByLabelText('Duration');
    fireEvent.change(input, { target: { value: '47' } });
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(chip()).toHaveTextContent('1 not saved');
    expect(row('Sermon')).toHaveTextContent('47 min');
    expect(screen.getByText('Planned end 10:48 AM')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(save).not.toHaveBeenCalled();

    // Leaving the box puts the last valid duration back and saves it.
    fireEvent.blur(input);
    expect(input).toHaveValue('47');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '47' });
  });

  it('closing with Escape while the duration is cleared saves the last valid duration', async () => {
    const { save, release } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    const input = within(editor()).getByLabelText('Duration');
    fireEvent.change(input, { target: { value: '47' } });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({ itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '47' });
    await release();
    expect(chip()).toHaveTextContent('Saved');
    expect(row('Sermon')).toHaveTextContent('47 min');
  });

  it('a duration cleared while its save is in flight never reads Saved', async () => {
    const { save, release } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    const input = within(editor()).getByLabelText('Duration');
    fireEvent.change(input, { target: { value: '47' } });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { value: 'x' } });
    await release();
    expect(chip()).toHaveTextContent('1 not saved');
    expect(chip()).not.toHaveTextContent('Saved');
    expect(input).toHaveValue('x');
    expect(row('Sermon')).toHaveTextContent('47 min');

    fireEvent.change(input, { target: { value: '47' } });
    expect(chip()).toHaveTextContent('Saved');
    await new Promise((r) => setTimeout(r, 50));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('marks a refused save Not saved, offers Retry in the header and sends it again', async () => {
    let fail = true;
    const save = jest.fn(
      async (r: FieldSaveRequest): Promise<SaveFieldResult> =>
        fail ? { status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' } : { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY },
    );
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Message' } });
    const retry = await screen.findByRole('button', { name: '1 not saved · Retry' });
    expect(within(editor()).getByText('Not saved')).toBeInTheDocument();
    expect(within(row('Message')).getByText('Not saved')).toBeInTheDocument();

    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(chip()).toHaveTextContent('Saved'));
    expect(save).toHaveBeenCalledTimes(2);
    expect(within(editor()).queryByText('Not saved')).not.toBeInTheDocument();
  });

  it('shows their version under the field; Use theirs takes it without saving, nothing is overwritten silently', async () => {
    const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'conflict', itemId: r.itemId, field: r.field, theirs: 'Message', by: PAOLO }));
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    const note = await screen.findByRole('alert');
    expect(note).toHaveTextContent('Paolo Reyes changed Title while you were typing. Your text is not saved yet.');
    expect(note).toHaveTextContent('Paolo’s version: Message');
    expect(chip()).toHaveTextContent('1 to review');
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon part 3');

    fireEvent.click(within(note).getByRole('button', { name: 'Use Paolo’s' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Message');
    expect(row('Message')).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('Use theirs on a song Rock holds as malformed text shows no song, matching the timeline', async () => {
    const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'conflict', itemId: r.itemId, field: r.field, theirs: 'not-a-song', by: PAOLO }));
    const services = { ...SERVICES, searchSongs: async () => [{ id: 12, title: 'Way Maker', key: 'C' }] };
    render(<Harness save={save} services={services} initial={{ editingId: ACT.sermon }} />);
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Way' } });
    fireEvent.click(await within(editor()).findByRole('button', { name: /Way Maker/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ itemId: ACT.sermon, field: 'SONGITEMID', baseValue: '', value: '12' }));
    const note = await screen.findByRole('alert');
    fireEvent.click(within(note).getByRole('button', { name: 'Use Paolo’s' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(editor()).queryByText('Song from the library')).not.toBeInTheDocument();
    expect(within(editor()).queryByRole('button', { name: /^Remove (Song from the library|Way Maker)$/ })).not.toBeInTheDocument();
    expect(within(editor()).getByRole('button', { name: 'Add song' })).toBeInTheDocument();
  });

  it('after a reload shows my saved title, a later revert by someone else shows instead of my value', async () => {
    const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    const original = fixturePlan({ canEdit: true });
    const withTitle = (title: string): ServicePlan => ({
      ...original,
      activities: original.activities.map((a) => (a.id === ACT.sermon ? { ...a, title, titleText: title } : a)),
    });
    const { rerender } = render(<Harness save={save} plan={original} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Message' } });
    await waitFor(() => expect(chip()).toHaveTextContent('Saved'));

    rerender(<Harness save={save} plan={withTitle('Message')} initial={{ editingId: ACT.sermon }} />);
    expect(row('Message')).toBeInTheDocument();
    // Paolo sets it back to the title first loaded.
    rerender(<Harness save={save} plan={withTitle('Sermon')} initial={{ editingId: ACT.sermon }} />);
    expect(row('Sermon')).toBeInTheDocument();
    expect(within(editor()).getByLabelText('Title')).toHaveValue('Sermon');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a reload from before my save landed keeps my confirmed title', async () => {
    const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    const original = fixturePlan({ canEdit: true });
    const { rerender } = render(<Harness save={save} plan={original} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Message' } });
    await waitFor(() => expect(chip()).toHaveTextContent('Saved'));
    rerender(<Harness save={save} plan={{ ...original, activities: [...original.activities] }} initial={{ editingId: ACT.sermon }} />);
    expect(row('Message')).toBeInTheDocument();
  });

  it('Keep mine sends my text over theirs on purpose', async () => {
    const save = jest
      .fn<Promise<SaveFieldResult>, [FieldSaveRequest]>()
      .mockResolvedValueOnce({ status: 'conflict', itemId: ACT.sermon, field: 'ACTIVITYTITLE', theirs: 'Message', by: PAOLO })
      .mockImplementation(async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0]).toEqual({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Message', value: 'Sermon part 3' });
    await waitFor(() => expect(chip()).toHaveTextContent('Saved'));
  });

  it('requires a title and does not send an empty one', async () => {
    const { save } = deferredSave();
    render(<Harness save={save} initial={{ editingId: ACT.sermon }} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: '   ' } });
    expect(within(editor()).getByText('Give the activity a title so others can find it.')).toBeInTheDocument();
    expect(within(editor()).getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true');
    expect(chip()).toHaveTextContent('1 not saved');
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps edits on this device while offline and says so', () => {
    const { save } = deferredSave();
    render(<Harness save={save} offline initial={{ editingId: ACT.sermon }} />);
    fireEvent.click(within(editor()).getByRole('button', { name: 'One minute longer' }));
    expect(within(editor()).getByText('On this device only')).toBeInTheDocument();
    expect(within(editor()).getByText('Offline. Saved on this device.')).toBeInTheDocument();
    expect(chip()).toHaveTextContent('Offline · 1 waiting');
    expect(within(editor()).getByRole('button', { name: 'Add person' })).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });

  it('removes a person and adds one from the Rock search, saving the people column', async () => {
    const { save, release } = deferredSave();
    const searchPeople = jest.fn(async (q: string) => [{ id: 7, name: `${q} Lopez` }]);
    function WithSearch() {
      const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
      const editing = useActivityEditing({ plan, save, services: { searchPeople }, initial: { editingId: ACT.sermon }, debounceMs: 10 });
      return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" actions={fixtureActions(plan)} offline={false} {...editing} />;
    }
    render(<WithSearch />);
    fireEvent.click(within(editor()).getByRole('button', { name: 'Remove Ptr. Noel Aquino' }));
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add person' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search people in Rock' }), { target: { value: 'Ana' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Ana Lopez' }, { timeout: 15_000 }));
    expect(searchPeople).toHaveBeenCalledWith('Ana');
    expect(row('Sermon')).toHaveTextContent('Ana Lopez');
    // The removal went first; the addition follows it on the confirmed value.
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({ itemId: ACT.sermon, field: 'PLATFORM', baseValue: 'Ptr. Noel Aquino', value: '' });
    await release();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0]).toEqual({ itemId: ACT.sermon, field: 'PLATFORM', baseValue: '', value: 'Ana Lopez' });
  }, 60_000);

  it('closes the people search with the button that opened it', () => {
    render(<Harness save={deferredSave().save} initial={{ editingId: ACT.sermon }} />);
    const add = within(editor()).getByRole('button', { name: 'Add person' });
    fireEvent.mouseDown(add);
    fireEvent.click(add);
    expect(screen.getByRole('dialog', { name: 'Search people in Rock' })).toBeInTheDocument();
    fireEvent.mouseDown(add);
    fireEvent.click(add);
    expect(screen.queryByRole('dialog', { name: 'Search people in Rock' })).not.toBeInTheDocument();
  });

  it('closes with Done or Escape and returns focus to the activity', () => {
    render(<Harness save={deferredSave().save} />);
    fireEvent.click(row('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.keyDown(within(editor()).getByLabelText('Title'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Edit activity' })).not.toBeInTheDocument();
    expect(row('Sermon')).toHaveFocus();
  });
});
