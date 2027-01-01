/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CreateBatchInput, CreateBatchResult } from '@/server-actions/v3/batch/createBatch';
import { NewServiceSheet, type NewServiceSheetProps } from '@/v3/services/NewServiceSheet';
import { FIXTURE_TEMPLATES, fixturePlanning } from '@/v3/services/fixtures/data';
import type { NewServiceForm } from '@/v3/services/model';
import type { ServiceActions } from '@/v3/services/types';
import { FIXTURE_KNOWN, GROW_CHOICES, GROW_DATES, fixtureBatchActions, growKnown, growOptions, sundayOptions } from '../fixtures/data';

const refresh = jest.fn();
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));

const SUNDAY: Partial<NewServiceForm> = { campus: 'MNL', type: 'sunday', date: '2026-12-20', startFrom: 't:901' };

type Create = (input: CreateBatchInput) => Promise<CreateBatchResult>;

/** createBatch that answers each row from `outcome` by its position in the list. */
function rowsAction(outcome: (key: string, call: number) => 'created' | 'bare' | 'skipped' | 'failed' | 'throw'): jest.Mock {
  let call = 0;
  return jest.fn(async (input: CreateBatchInput): Promise<CreateBatchResult> => {
    call += 1;
    const options = sundayOptions(input.date, input.scheduleId);
    const all = [...(options.sessions ?? []), ...(options.upcoming?.rows ?? [])];
    const key = input.only![0];
    const r = all.find((x) => x.key === key)!;
    const result = outcome(key, call);
    if (result === 'throw') throw new Error('network');
    if (result === 'created' || result === 'bare')
      return { ok: true, rows: [{ ...r, status: 'created', channelId: 900 + call, startApplied: result === 'created' }] };
    if (result === 'skipped') return { ok: true, rows: [{ ...r, status: 'skipped', channelId: 800 }] };
    return { ok: true, rows: [{ ...r, status: 'failed', code: 'runsheet_failed', message: 'no' }] };
  });
}

function setup(props: Partial<NewServiceSheetProps> = {}, createBatch: Create = rowsAction(() => 'created')) {
  const base = fixtureBatchActions();
  const actions: ServiceActions = {
    ...base,
    getBatchOptions: jest.fn(base.getBatchOptions!),
    createBatch: jest.fn(createBatch),
  };
  const onClose = jest.fn();
  const onCreated = jest.fn();
  const all: NewServiceSheetProps = {
    open: true,
    onClose,
    planning: fixturePlanning(true),
    templates: FIXTURE_TEMPLATES,
    initialCampus: 'MNL',
    actions,
    online: true,
    onCreated,
    initialForm: SUNDAY,
    knownRunsheets: FIXTURE_KNOWN,
    ...props,
  };
  const utils = render(<NewServiceSheet {...all} />);
  return { ...utils, actions, onClose, onCreated, props: all };
}

const createFor = () => screen.queryByRole('group', { name: 'Create for' });
const pick = (name: RegExp | string) => fireEvent.click(screen.getByRole('radio', { name }));
const primary = () => screen.getByRole('button', { name: /^Create/ });

async function chooseNine() {
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).toBeInTheDocument());
  pick('Sunday Service · 9AM');
  await waitFor(() => expect(createFor()).toBeInTheDocument());
}

beforeEach(() => {
  refresh.mockClear();
  push.mockClear();
});

describe('Create for', () => {
  it('is hidden before a schedule is chosen and with New schedule, and shown with the options that apply', async () => {
    const { actions } = setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: /New schedule/ })).toBeInTheDocument());
    expect(createFor()).toBeNull();
    pick(/New schedule/);
    expect(createFor()).toBeNull();
    expect(actions.getBatchOptions).not.toHaveBeenCalled();
    await chooseNine();
    expect(actions.getBatchOptions).toHaveBeenCalledWith({ campus: 'MNL', type: 'sunday', date: '2026-12-20', scheduleId: 501 });
    const group = within(createFor()!);
    expect(group.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual([
      'This service onlySunday Service · 9AM, Sun 20 Dec',
      'All sessions on this date3 Sunday Service sessions on Sun 20 Dec: 9AM, 11AM, 4PM',
      'Upcoming datesThis date and the ones after it for Sunday Service · 9AM',
    ]);
    expect(group.getByRole('radio', { name: /This service only/ })).toBeChecked();
    expect(primary()).toHaveTextContent('Create runsheet');
  });

  it('is not rendered when neither batch option applies', async () => {
    const { actions } = setup({ initialForm: { ...SUNDAY, type: 'events', date: '2026-12-24' } });
    await waitFor(() => expect(screen.getByRole('radio', { name: /Christmas Eve/ })).toBeInTheDocument());
    pick(/Christmas Eve/);
    await waitFor(() => expect(actions.getBatchOptions).toHaveBeenCalledTimes(1));
    await act(async () => {
      await (actions.getBatchOptions as jest.Mock).mock.results[0].value;
    });
    expect(createFor()).toBeNull();
    // Positive control: a Sunday schedule with options shows the group in the same sheet.
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'sunday' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    await chooseNine();
  });

  it('keeps a schedule picked the moment its list appears, before the old choice is cleared (issue 481)', async () => {
    const { actions } = setup({ initialForm: { ...SUNDAY, type: 'events', date: '2026-12-24' } });
    await waitFor(() => expect(screen.getByRole('radio', { name: /Christmas Eve/ })).toBeInTheDocument());
    pick(/Christmas Eve/);
    await waitFor(() => expect(actions.getBatchOptions).toHaveBeenCalledTimes(1));
    // Presses 9AM as soon as it is drawn: after React has drawn the list, before its effects have run.
    let pressed = false;
    const watch = new MutationObserver(() => {
      const nine = pressed ? null : screen.queryByRole('radio', { name: 'Sunday Service · 9AM' });
      if (!nine) return;
      pressed = true;
      nine.click();
    });
    watch.observe(document.body, { childList: true, subtree: true });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'sunday' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    await waitFor(() => expect(pressed).toBe(true));
    watch.disconnect();
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).toBeChecked();
  });

  it('loads the options again after a failed load when the schedule is chosen again', async () => {
    const { actions } = setup();
    const real = actions.getBatchOptions as jest.Mock;
    const ok = real.getMockImplementation()!;
    real.mockImplementationOnce(async () => ({ ok: false, error: 'Could not check Rock.' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).toBeInTheDocument());
    pick('Sunday Service · 9AM');
    await waitFor(() => expect(real).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(createFor()).toBeNull();
    real.mockImplementation(ok);
    pick('Sunday Service · 11AM');
    pick('Sunday Service · 9AM');
    await waitFor(() => expect(real).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(createFor()).toBeInTheDocument());
  });

  it('a change of date and back still returns the choice to This service only', async () => {
    setup();
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-27' } });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /This service only/ })).toBeChecked();
    expect(primary()).toHaveTextContent('Create runsheet');
  });

  it('a cleared date and back also returns the choice to This service only', async () => {
    setup();
    await chooseNine();
    pick(/All sessions on this date/);
    expect(screen.getByRole('radio', { name: /All sessions on this date/ })).toBeChecked();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await waitFor(() => expect(createFor()).toBeNull());
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /This service only/ })).toBeChecked();
    expect(primary()).toHaveTextContent('Create runsheet');
  });

  it('previews All sessions with duplicates marked, and goes back to This service only when the date changes', async () => {
    setup();
    await chooseNine();
    pick(/All sessions on this date/);
    const list = screen.getByRole('group', { name: 'What will be created' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '9AM · Sun 20 DecHas a runsheet',
      '11AM · Sun 20 DecHas a runsheet',
      '4PM · Sun 20 DecNew',
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('1 runsheet will be created. 2 already have a runsheet and are left as they are.');
    expect(primary()).toHaveTextContent('Create 1 runsheet');
    expect(screen.getByText('Each runsheet is visible to people with access as soon as it is created.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-27' } });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).toBeInTheDocument());
    pick('Sunday Service · 9AM');
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /This service only/ })).toBeChecked();
    expect(screen.queryByRole('group', { name: 'What will be created' })).toBeNull();
  });

  it('lets a Grow-only editor create one session or the rest of the course, with existing runsheets marked', async () => {
    const known = growKnown();
    const create = jest.fn(async (input: CreateBatchInput): Promise<CreateBatchResult> => {
      const r = growOptions().course!.find((x) => x.key === input.only![0])!;
      return { ok: true, rows: [{ ...r, status: 'created', channelId: 900, startApplied: true }] };
    });
    const actions: ServiceActions = {
      ...fixtureBatchActions(),
      getScheduleChoices: async () => ({ ok: true, choices: GROW_CHOICES, canAddSchedule: false, timeZone: 'Asia/Manila' }),
      createBatch: create,
    };
    setup({
      actions,
      planning: fixturePlanning(false).filter((p) => p.campus === 'MNL').map((p) => ({ ...p, types: ['grow'] })),
      initialForm: { campus: 'MNL', type: 'grow', date: GROW_DATES[0], startFrom: 'empty' },
      knownRunsheets: known,
    });
    expect(within(screen.getByLabelText('Type')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Grow']);
    await waitFor(() => expect(screen.getByRole('radio', { name: /Grow Class/ })).toBeInTheDocument());
    pick(/Grow Class/);
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    expect(within(createFor()!).getByRole('radio', { name: /This service only/ })).toBeChecked();
    expect(primary()).toHaveTextContent('Create runsheet');
    pick(/All remaining sessions of this course/);
    expect(primary()).toHaveTextContent('Create 3 runsheets');
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: /3 runsheets created/ })).toBeInTheDocument();
    // The session that has a runsheet is never sent.
    expect(create.mock.calls.map(([input]) => [input.mode, input.only])).toEqual(
      growOptions().course!.slice(1).map((r) => ['course', [r.key]]),
    );
  });

  it('disables Create when every runsheet already exists', async () => {
    const { actions } = setup({ initialForm: { ...SUNDAY, date: '2026-12-13' } });
    await chooseNine();
    pick(/All sessions on this date/);
    expect(screen.getByText('Nothing to create.')).toBeInTheDocument();
    expect(primary()).toHaveTextContent('Create runsheets');
    expect(primary()).toBeDisabled();
    fireEvent.click(primary());
    expect(actions.createBatch).not.toHaveBeenCalled();
  });

  it('steps Number of dates within 2 to the maximum and keeps the last valid preview for a typed value out of range', async () => {
    const { actions } = setup();
    await chooseNine();
    pick(/Upcoming dates/);
    const input = screen.getByLabelText(/Number of dates/) as HTMLInputElement;
    expect(input.value).toBe('4');
    expect(screen.getByText('Rock has 8 coming up')).toBeInTheDocument();
    expect(screen.getByText('Counts Sun 20 Dec as the first date.')).toBeInTheDocument();
    const fewer = screen.getByRole('button', { name: 'One date fewer' });
    const more = screen.getByRole('button', { name: 'One date more' });
    fireEvent.click(fewer);
    fireEvent.click(fewer);
    expect(input.value).toBe('2');
    expect(fewer).toBeDisabled();
    fireEvent.change(input, { target: { value: '8' } });
    expect(more).toBeDisabled();
    expect(primary()).toHaveTextContent('Create 7 runsheets');

    fireEvent.change(input, { target: { value: '12' } });
    expect(primary()).toHaveTextContent('Create 7 runsheets');
    fireEvent.click(primary());
    expect(await screen.findByText('Enter a number from 2 to 8.')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(input).toHaveFocus());
    expect(actions.createBatch).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.queryByText('Enter a number from 2 to 8.')).toBeNull();
    expect(primary()).toHaveTextContent('Create 2 runsheets');
  });

  it('offline shows the batch options disabled with Needs a connection', async () => {
    const { rerender, props, actions } = setup();
    await chooseNine();
    pick(/All sessions on this date/);
    expect(primary()).toHaveTextContent('Create 1 runsheet');
    rerender(<NewServiceSheet {...props} online={false} actions={props.actions} />);
    expect(primary()).toHaveTextContent('Create runsheet');
    fireEvent.click(primary());
    expect(actions.createBatch).not.toHaveBeenCalled();
    const sessions = screen.getByRole('radio', { name: /All sessions on this date/ });
    expect(sessions).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Upcoming dates/ })).toBeDisabled();
    expect(within(createFor()!).getAllByText('Needs a connection.')).toHaveLength(2);
    expect(screen.getByRole('radio', { name: /This service only/ })).toBeChecked();
  });
});

describe('Creating and result', () => {
  it('creates one at a time in list order, cannot be closed while creating, and announces progress', async () => {
    const pending: Array<(r: CreateBatchResult) => void> = [];
    const create = jest.fn(
      (input: CreateBatchInput) =>
        new Promise<CreateBatchResult>((resolve) => {
          pending.push(resolve);
          void input;
        }),
    );
    const { onClose } = setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, create);
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Creating 1 of 3' })).toBeInTheDocument();
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ mode: 'sessions', scheduleId: 501, date: '2026-12-27', templateId: 901, only: ['501:2026-12-27'] });
    expect(screen.getByText('Creating 1 of 3.')).toHaveAttribute('role', 'status');
    // The close button is taken out while creating.
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(dialog.querySelector('.v3-sheet-h > button')).not.toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.v3-scrim')!);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Creating 1 of 3' })).toHaveFocus());

    const opts = sundayOptions('2026-12-27').sessions!;
    for (let i = 0; i < 3; i++) {
      await waitFor(() => expect(pending).toHaveLength(i + 1));
      expect(create).toHaveBeenCalledTimes(i + 1);
      expect(create.mock.calls[i][0].only).toEqual([opts[i].key]);
      // The heading carries the live progress and keeps focus as it changes.
      const heading = within(dialog).getByRole('heading', { name: `Creating ${i + 1} of 3` });
      expect(heading).toHaveFocus();
      // The progress status is announced: nothing around it is marked busy.
      expect(screen.getByText(`Creating ${i + 1} of 3.`).closest('[aria-busy="true"]')).toBeNull();
      const items = within(dialog).getAllByRole('listitem').map((li) => li.textContent);
      expect(items[i]).toContain('Creating in Rock');
      if (i < 2) expect(items[i + 1]).toContain('Waiting');
      await act(async () => pending[i]({ ok: true, rows: [{ ...opts[i], status: 'created', channelId: 700 + i, startApplied: true }] }));
    }
    expect(await screen.findByRole('heading', { name: '3 runsheets created' })).toBeInTheDocument();
    expect(screen.getByText('Each one starts from the template and is visible to people with access.')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('after a partial failure Try again runs only the rows not created, and rows open their runsheet', async () => {
    const create = rowsAction((key, call) => (key === '501:2027-01-10' && call === 3 ? 'failed' : 'created'));
    const { onCreated, onClose } = setup({}, create);
    await chooseNine();
    pick(/Upcoming dates/);
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: '2 created, 1 not created' })).toBeInTheDocument();
    // The row that already had a runsheet was never sent.
    expect(create.mock.calls.map((c) => c[0].only)).toEqual([['501:2026-12-27'], ['501:2027-01-03'], ['501:2027-01-10']]);
    expect(create.mock.calls[0][0]).toMatchObject({ mode: 'upcoming', count: 4 });
    expect(screen.getByRole('alert')).toHaveTextContent('Rock did not accept 1 runsheet.The ones marked Created are saved. Try again for the rest.');
    expect(screen.getByRole('button', { name: 'Open Sun 20 Dec · 9AM Skipped' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Sun 10 Jan/ })).toBeNull();
    expect(screen.getByText('Open one to start planning.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again (1)' }));
    expect(await screen.findByRole('heading', { name: '3 runsheets created' })).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(4);
    expect(create.mock.calls[3][0].only).toEqual(['501:2027-01-10']);
    expect(screen.getByText('1 skipped because it already has a runsheet.', { exact: false })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open Sun 27 Dec · 9AM Created' }));
    expect(onClose).toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith('/services/901');
  });

  it('a row created without the template is marked, warned about and still opens', async () => {
    const create = rowsAction((_key, call) => (call === 2 ? 'bare' : 'created'));
    const { onCreated } = setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, create);
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: '3 runsheets created' })).toBeInTheDocument();
    expect(screen.getByText('The template was not applied to 1 runsheet.')).toBeInTheDocument();
    expect(screen.getByText("2 start from the template and 1 with Rock's default content. All are visible to people with access.")).toBeInTheDocument();
    expect(screen.queryByText('Each one starts from the template and is visible to people with access.')).not.toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['Open 9AM · Sun 27 DecCreated', 'Open 11AM · Sun 27 DecCreated with default content', 'Open 4PM · Sun 27 DecCreated']);
    fireEvent.click(screen.getByRole('button', { name: 'Open 11AM · Sun 27 Dec Created with default content' }));
    expect(onCreated).toHaveBeenCalledWith('/services/902');
  });

  it('keeps a row created with default content marked through Try again, which resends only the failed row', async () => {
    const create = rowsAction((_key, call) => (call === 1 ? 'bare' : call === 2 ? 'throw' : 'created'));
    setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, create);
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: '2 created, 1 not created' })).toBeInTheDocument();
    expect(screen.getByText('The template was not applied to 1 runsheet.')).toBeInTheDocument();
    expect(screen.getByText('Rock did not accept 1 runsheet.')).toBeInTheDocument();
    const failedKey = create.mock.calls[1][0].only;
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again (1)' })));
    expect(await screen.findByRole('heading', { name: '3 runsheets created' })).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(4);
    expect(create.mock.calls[3][0].only).toEqual(failedKey);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Open 9AM · Sun 27 DecCreated with default content',
      'Open 11AM · Sun 27 DecCreated',
      'Open 4PM · Sun 27 DecCreated',
    ]);
    expect(screen.getByText('The template was not applied to 1 runsheet.')).toBeInTheDocument();
  });

  it('a row Rock already has ends as Skipped, and a thrown request as Not created', async () => {
    const create = rowsAction((_key, call) => (call === 1 ? 'skipped' : 'throw'));
    setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, create);
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: 'Nothing was created' })).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['Open 9AM · Sun 27 DecSkipped', '11AM · Sun 27 DecNot created', '4PM · Sun 27 DecNot created']);
    // Rock had a runsheet the list did not show: the list is reloaded.
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('after a total failure the entries are kept for next time; after a success they are cleared', async () => {
    let fail = true;
    const create = rowsAction(() => (fail ? 'failed' : 'created'));
    const { rerender, props, actions } = setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, create);
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: 'Nothing was created' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was changed. Your choices are kept if you close this.');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    rerender(<NewServiceSheet {...props} open={false} />);
    rerender(<NewServiceSheet {...props} open />);
    // The kept schedule is confirmed again, so the batch options reload; Create for shows once they load.
    await waitFor(() => expect(actions.getBatchOptions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(createFor()).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('radio', { name: /All sessions on this date/ })).toBeChecked());
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-27');

    fail = false;
    fireEvent.click(primary());
    expect(await screen.findByRole('heading', { name: '3 runsheets created' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    rerender(<NewServiceSheet {...props} open={false} />);
    rerender(<NewServiceSheet {...props} open />);
    // Back to the sheet's own starting entries: no schedule chosen, so no Create for.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sunday Service · 9AM' })).not.toBeChecked());
    expect(createFor()).toBeNull();
  });

  it('offline, Try again is disabled with Trying again needs a connection', async () => {
    const { rerender, props } = setup({ initialForm: { ...SUNDAY, date: '2026-12-27' } }, rowsAction(() => 'failed'));
    await chooseNine();
    pick(/All sessions on this date/);
    fireEvent.click(primary());
    expect(await screen.findByRole('button', { name: 'Try again (3)' })).toBeEnabled();
    rerender(<NewServiceSheet {...props} online={false} />);
    expect(screen.getByRole('button', { name: 'Try again (3)' })).toBeDisabled();
    expect(screen.getByText('Trying again needs a connection.')).toBeInTheDocument();
  });
});
