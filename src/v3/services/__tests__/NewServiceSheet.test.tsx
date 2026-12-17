/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FIXTURE_TEMPLATES, fixturePlanning, fixtureServiceActions, seededChoices } from '../fixtures/data';
import { NEW_SCHEDULE_OFFLINE, NO_SCHEDULE_PERMISSION, NewServiceSheet, type NewServiceSheetProps } from '../NewServiceSheet';
import { EMPTY_START, type NewServiceForm } from '../model';
import type { CreateServiceResult, ServiceActions } from '../types';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }));

const SUNDAY: Partial<NewServiceForm> = { campus: 'MNL', type: 'sunday', date: '2026-12-20', startFrom: 't:901' };

function setup(props: Partial<NewServiceSheetProps> = {}, create?: (input: unknown) => Promise<CreateServiceResult>) {
  const base = fixtureServiceActions(true);
  const actions: ServiceActions = {
    getScheduleChoices: jest.fn(base.getScheduleChoices),
    createService: jest.fn(
      create ??
        (async (): Promise<CreateServiceResult> => ({
          ok: true,
          channelId: 77,
          title: 't',
          scheduleId: 1,
          scheduleCreated: false,
          existed: false,
          startApplied: true,
        })),
    ),
  };
  const onCreated = jest.fn();
  const utils = render(
    <NewServiceSheet
      open
      onClose={jest.fn()}
      planning={fixturePlanning(true)}
      templates={FIXTURE_TEMPLATES}
      initialCampus="MNL"
      actions={actions}
      online
      onCreated={onCreated}
      initialForm={SUNDAY}
      {...props}
    />,
  );
  return { ...utils, actions, onCreated };
}

const primary = () => screen.getByRole('button', { name: /^Create/ });
const radios = () => screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).name.endsWith('-schedule'));
const radioNames = () => radios().map((r) => r.closest('label')!.textContent);

describe('New service sheet', () => {
  it('offers a read-only link to the Classic creator from the New service flow for Grow planners', async () => {
    const { actions } = setup({ planning: fixturePlanning(true).map((option) => option.campus === 'MNL' ? { ...option, types: [...option.types, 'grow'] } : option) });
    const grow = within(screen.getByRole('dialog', { name: 'New service' })).getByRole('link', { name: 'Create Grow runsheets (Classic)' });
    expect(grow).toHaveAttribute('href', '/create');
    await waitFor(() => expect(radios()).toHaveLength(4));
    expect(actions.createService).not.toHaveBeenCalled();
  });

  it('does not offer Classic Grow when the selected campus does not offer the Grow type', async () => {
    setup({ planning: fixturePlanning(true).map((option) => ({ ...option, types: option.types.filter((type) => type !== 'grow') })) });
    await waitFor(() => expect(radios()).toHaveLength(4));
    expect(screen.queryByRole('link', { name: /Create Grow runsheets/ })).not.toBeInTheDocument();
  });

  it('shows the fields in SPEC order and the Rock schedules with New schedule last', async () => {
    const { container, actions } = setup();
    expect(Array.from(container.ownerDocument.querySelectorAll('.v3-ns .v3-lab'), (l) => l.firstChild?.textContent)).toEqual([
      'Start from',
      'Campus',
      'Type',
      'Date',
      'Schedule',
    ]);
    await waitFor(() => expect(radios()).toHaveLength(4));
    expect(actions.getScheduleChoices).toHaveBeenCalledWith({ campus: 'MNL', type: 'sunday', date: '2026-12-20' });
    expect(radioNames()).toEqual([
      'Sunday Service · 9:00 AM',
      'Sunday Service · 11:00 AM',
      'Sunday Service · 4:00 PM',
      'New scheduleNot in Rock yet. Add it here.',
    ]);
    expect(screen.getByText('From Rock · Sunday services')).toBeInTheDocument();
    expect(primary()).toHaveTextContent('Create runsheet');
  });

  it('says when Rock has no schedule for the date, leaving New schedule as the only option', async () => {
    setup({ initialForm: { ...SUNDAY, type: 'events', date: '2026-12-31' } });
    expect(await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.')).toBeInTheDocument();
    expect(radioNames()).toEqual(['New scheduleNot in Rock yet. Add it here.']);
  });

  it('replaces New schedule with the ask-an-administrator line without permission', async () => {
    const form = { ...SUNDAY, type: 'events' as const, date: '2026-12-31' };
    setup({ planning: fixturePlanning(false), initialForm: form, initialChoices: seededChoices({ campus: 'MNL', type: 'events', date: '2026-12-31' }, false) });
    expect(screen.getByText(NO_SCHEDULE_PERMISSION)).toBeInTheDocument();
    expect(screen.queryByText('New schedule')).toBeNull();
    fireEvent.click(primary());
    expect(await screen.findByText('Choose a schedule.')).toBeInTheDocument();
    // No radio to focus: focus goes to the Schedule group, which the error describes.
    await waitFor(() => expect(document.activeElement?.tagName).toBe('FIELDSET'));
    expect(document.activeElement).toHaveAttribute('aria-describedby');
  });

  it('refuses to submit without a schedule, showing the error under it and focusing the first choice', async () => {
    const { actions } = setup();
    await waitFor(() => expect(radios()).toHaveLength(4));
    fireEvent.click(primary());
    const error = await screen.findByText('Choose a schedule, or add a new one.');
    expect(actions.createService).not.toHaveBeenCalled();
    const first = radios()[0];
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute('aria-describedby')).toBe(error.closest('p')!.id);
  });

  it('creates from an existing schedule and opens the new runsheet', async () => {
    const { actions, onCreated } = setup();
    await waitFor(() => expect(radios()).toHaveLength(4));
    fireEvent.click(radios()[1]);
    await act(async () => fireEvent.click(primary()));
    expect(actions.createService).toHaveBeenCalledTimes(1);
    expect(actions.createService).toHaveBeenCalledWith({ campus: 'MNL', type: 'sunday', date: '2026-12-20', templateId: 901, scheduleId: 502 });
    expect(onCreated).toHaveBeenCalledWith('/services/77');
  });

  it('opens the inline New schedule form with the time zone, next dates and consequence note', async () => {
    setup();
    await waitFor(() => expect(radios()).toHaveLength(4));
    fireEvent.click(screen.getByRole('radio', { name: /New schedule/ }));
    expect(primary()).toHaveTextContent('Create schedule and runsheet');
    for (const label of ['Schedule name', 'Starts', 'Ends']) expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'One time' })).toBeChecked();
    expect(screen.queryByText('On these days')).toBeNull();
    expect(screen.getByText('Times are in Asia/Manila, the campus time zone, whatever your device says.')).toBeInTheDocument();
    expect(screen.getByText(/Next dates:/).parentElement).toHaveTextContent('Next dates: Sun 20 Dec');
    expect(screen.getByText(/This adds a schedule to Rock under Sunday services · Manila\./)).toBeInTheDocument();
    expect(screen.queryByText(/first date only/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    expect(screen.getByText('On these days')).toBeInTheDocument();
    expect(screen.getByLabelText('Last date (optional)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
    expect(screen.getByRole('button', { name: 'Sunday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Next dates:/).parentElement).toHaveTextContent(
      'Next dates: Sun 20 Dec, Sun 27 Dec, Sun 3 Jan, Sun 10 Jan and on',
    );
    expect(screen.getByText(/The runsheet is created for the first date only\./)).toBeInTheDocument();
  });

  it('validates the new schedule inline: end before start and no day chosen', async () => {
    const { actions } = setup({
      initialForm: { ...SUNDAY, type: 'youth', date: '2026-12-16', schedule: 'new', repeats: 'weekly', name: 'Youth Midweek', startTime: '19:00', endTime: '18:00' },
    });
    fireEvent.click(primary());
    expect(await screen.findByText('End time must be after start time.')).toBeInTheDocument();
    expect(screen.getByText('Choose at least one day.')).toBeInTheDocument();
    expect(screen.getByLabelText('Starts')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Ends')).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(screen.getByLabelText('Starts'));
    expect(actions.createService).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '21:00' } });
    expect(screen.queryByText('End time must be after start time.')).toBeNull();
  });

  it('asks for a schedule name and times', async () => {
    setup({ initialForm: { ...SUNDAY, schedule: 'new' } });
    fireEvent.click(primary());
    expect(await screen.findByText('Enter a schedule name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a start and an end time.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('Schedule name'));
  });

  it('shows Creating in Rock while saving, ignores a second press, and keeps every entry when Rock refuses', async () => {
    let finish!: (r: CreateServiceResult) => void;
    const { actions } = setup(
      { initialForm: { ...SUNDAY, type: 'events', date: '2026-12-31', schedule: 'new', name: 'New Year Eve Thanksgiving', startTime: '21:00', endTime: '23:30' } },
      () => new Promise((resolve) => (finish = resolve)),
    );
    await act(async () => fireEvent.click(primary()));
    const busy = screen.getByRole('button', { name: /Creating in Rock/ });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(busy);
    expect(actions.createService).toHaveBeenCalledTimes(1);
    expect(actions.createService).toHaveBeenCalledWith(
      expect.objectContaining({ newSchedule: expect.objectContaining({ name: 'New Year Eve Thanksgiving', repeats: 'once', startTime: '21:00' }) }),
    );

    await act(async () => finish({ ok: false, code: 'schedule_rejected', message: 'x' }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Rock did not accept the new schedule.');
    expect(alert).toHaveTextContent('Nothing was created. Your entries are still here.');
    expect(document.activeElement).toBe(alert);
    expect(screen.getByLabelText('Schedule name')).toHaveValue('New Year Eve Thanksgiving');
    expect(screen.getByLabelText('Starts')).toHaveValue('21:00');
    expect(primary()).toHaveTextContent('Create schedule and runsheet');
  });

  it('puts server field errors under their fields and shows other failures as an alert', async () => {
    const first = setup({ initialForm: { ...SUNDAY, schedule: 's:501' } }, async () => ({
      ok: false,
      code: 'validation',
      fieldErrors: { schedule: 'That schedule is not in Rock for this date any more. Choose another.' },
    }));
    await waitFor(() => expect(radios()).toHaveLength(4));
    await act(async () => fireEvent.click(primary()));
    expect(screen.getByText('That schedule is not in Rock for this date any more. Choose another.')).toBeInTheDocument();
    first.unmount();

    const second = setup({ initialForm: { ...SUNDAY, schedule: 's:501' } }, async () => ({ ok: false, code: 'runsheet_failed', message: 'The runsheet could not be created in Rock. Try again.' }));
    await waitFor(() => expect(radios()).toHaveLength(4));
    await act(async () => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent('The runsheet could not be created in Rock. Try again.');
    second.unmount();

    setup({ initialForm: { ...SUNDAY, schedule: 's:501' } }, async () => {
      throw new Error('network');
    });
    await waitFor(() => expect(radios()).toHaveLength(4));
    await act(async () => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach Rock.');
  });

  it('offline: New schedule needs a connection and disables the primary button', async () => {
    const { actions } = setup({ online: false, initialForm: { ...SUNDAY, schedule: 'new' }, initialChoices: seededChoices({ campus: 'MNL', type: 'sunday', date: '2026-12-20' }) });
    expect(screen.getByText('Needs a connection.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /New schedule/ })).toBeDisabled();
    expect(primary()).toBeDisabled();
    expect(screen.getByText(NEW_SCHEDULE_OFFLINE)).toBeInTheDocument();
    // Schedules already loaded can still be chosen.
    fireEvent.click(radios()[0]);
    expect(primary()).toBeEnabled();
    expect(actions.getScheduleChoices).not.toHaveBeenCalled();
  });

  it('offline with no override reads the device state first and never asks Rock', async () => {
    const spy = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      const { actions } = setup({ online: undefined });
      expect(screen.getByText('Rock schedules need a connection to load.')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /New schedule/ })).toBeDisabled();
      await act(async () => {});
      expect(actions.getScheduleChoices).not.toHaveBeenCalled();
      expect(screen.queryByText('Could not load schedules from Rock. Try again.')).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('offline with nothing loaded says the schedules need a connection', () => {
    const { actions } = setup({ online: false });
    expect(screen.getByText('Rock schedules need a connection to load.')).toBeInTheDocument();
    expect(actions.getScheduleChoices).not.toHaveBeenCalled();
  });

  it('unchooses a schedule that the new date does not have', async () => {
    const { actions } = setup({ initialForm: { ...SUNDAY, schedule: 's:501' } });
    await waitFor(() => expect(radios()[0]).toBeChecked());
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-21' } });
    expect(await screen.findByText('No schedule in Rock for Manila on Mon 21 Dec under Sunday services.')).toBeInTheDocument();
    // Back on the first date, nothing is chosen any more.
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    await waitFor(() => expect(radios()).toHaveLength(4));
    expect(radios().filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    fireEvent.click(primary());
    expect(await screen.findByText('Choose a schedule, or add a new one.')).toBeInTheDocument();
    expect(actions.createService).not.toHaveBeenCalled();
  });

  it('never sends a schedule while the list for the entries is still loading', async () => {
    const getScheduleChoices = jest.fn(() => new Promise<never>(() => undefined));
    const createService = jest.fn();
    setup({ actions: { getScheduleChoices, createService }, initialForm: { ...SUNDAY, schedule: 's:501' } });
    expect(screen.getByText('Loading schedules from Rock')).toBeInTheDocument();
    fireEvent.click(primary());
    expect(await screen.findByText('Choose a schedule, or add a new one.')).toBeInTheDocument();
    expect(createService).not.toHaveBeenCalled();
  });

  it('after the runsheet fails behind an added schedule, reloads the list and retries with that schedule', async () => {
    const added = { id: 600, name: 'New Year Eve Thanksgiving', time: '9PM', categoryId: 2 };
    const getScheduleChoices = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' })
      .mockResolvedValue({ ok: true, choices: [added], canAddSchedule: true, timeZone: 'Asia/Manila' });
    const createService = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: 'runsheet_failed',
        message: 'The schedule was added to Rock, but the runsheet could not be created.',
        scheduleId: 600,
      })
      .mockResolvedValue({ ok: true, channelId: 88, title: 't', scheduleId: 600, scheduleCreated: false, existed: false, startApplied: true });
    const { onCreated } = setup({
      actions: { getScheduleChoices, createService },
      initialForm: { ...SUNDAY, type: 'events', date: '2026-12-31', schedule: 'new', name: 'New Year Eve Thanksgiving', startTime: '21:00', endTime: '23:30' },
    });
    await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
    await act(async () => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent('The runsheet was not created.');
    await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('radio', { name: 'New Year Eve Thanksgiving · 9:00 PM' })).toBeChecked();
    expect(primary()).toHaveTextContent('Create runsheet');

    await act(async () => fireEvent.click(primary()));
    expect(createService).toHaveBeenLastCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-31', templateId: 901, scheduleId: 600 });
    expect(onCreated).toHaveBeenCalledWith('/services/88');
  });

  describe('after the runsheet fails behind an added schedule', () => {
    const entries = { ...SUNDAY, type: 'events' as const, date: '2026-12-31', schedule: 'new', name: 'New Year Eve Thanksgiving', startTime: '21:00', endTime: '23:30' };
    const failedThenOk = () =>
      jest
        .fn()
        .mockResolvedValueOnce({ ok: false, code: 'runsheet_failed', message: 'The schedule was added to Rock, but the runsheet could not be created.', scheduleId: 600 })
        .mockResolvedValue({ ok: true, channelId: 88, title: 't', scheduleId: 600, scheduleCreated: false, existed: false, startApplied: true });
    const scheduleCreates = (createService: jest.Mock) => createService.mock.calls.filter(([input]) => 'newSchedule' in input).length;

    it('keeps that schedule through an edited Start from, so the retry creates exactly one schedule', async () => {
      const getScheduleChoices = jest.fn().mockResolvedValue({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' });
      const createService = failedThenOk();
      const { onCreated } = setup({ actions: { getScheduleChoices, createService }, initialForm: entries });
      await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
      await act(async () => fireEvent.click(primary()));
      expect(screen.getByRole('alert')).toHaveTextContent('The runsheet was not created.');
      // The reload still lacks 600 (Rock's list lags), and the planner edits an entry.
      await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
      fireEvent.change(screen.getByLabelText('Start from'), { target: { value: EMPTY_START } });
      const kept = screen.getByRole('radio', { name: /New Year Eve Thanksgiving · 9:00 PM/ });
      expect(kept).toBeChecked();
      expect(screen.getByRole('radio', { name: /New schedule/ })).toBeDisabled();
      expect(primary()).toHaveTextContent('Create runsheet');

      await act(async () => fireEvent.click(primary()));
      expect(createService).toHaveBeenCalledTimes(2);
      expect(createService).toHaveBeenLastCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-31', empty: true, scheduleId: 600 });
      expect(scheduleCreates(createService)).toBe(1);
      expect(onCreated).toHaveBeenCalledWith('/services/88');
    });

    it('retries an edited date with that schedule, and lets it go once Rock says it does not fit', async () => {
      const getScheduleChoices = jest.fn().mockResolvedValue({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' });
      const createService = jest
        .fn()
        .mockResolvedValueOnce({ ok: false, code: 'runsheet_failed', message: 'The schedule was added to Rock, but the runsheet could not be created.', scheduleId: 600 })
        .mockResolvedValue({ ok: false, code: 'validation', fieldErrors: { schedule: 'That schedule is not in Rock for this date any more. Choose another.' } });
      setup({ actions: { getScheduleChoices, createService }, initialForm: entries });
      await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
      await act(async () => fireEvent.click(primary()));

      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-30' } });
      await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-30' }));
      await waitFor(() => expect(screen.getByRole('radio', { name: /New Year Eve Thanksgiving · 9:00 PM/ })).toBeChecked());

      await act(async () => fireEvent.click(primary()));
      expect(createService).toHaveBeenLastCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-30', templateId: 901, scheduleId: 600 });
      expect(scheduleCreates(createService)).toBe(1);
      // Refused: the kept schedule is let go, nothing is chosen and New schedule can be picked again.
      expect(await screen.findByText('That schedule is not in Rock for this date any more. Choose another.')).toBeInTheDocument();
      expect(screen.queryByRole('radio', { name: /New Year Eve Thanksgiving/ })).not.toBeInTheDocument();
      const fresh = screen.getByRole('radio', { name: /New schedule/ });
      expect(fresh).toBeEnabled();
      await act(async () => fireEvent.click(primary()));
      expect(createService).toHaveBeenCalledTimes(2);
    });

    it('retries a weekly schedule on the first date Rock gives it, so the retry creates exactly one schedule', async () => {
      const getScheduleChoices = jest.fn().mockResolvedValue({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' });
      const createService = failedThenOk();
      // Entered on Wed 16 Dec, repeating on Sundays: Rock's schedule starts Sun 20 Dec.
      setup({ actions: { getScheduleChoices, createService }, initialForm: { ...entries, date: '2026-12-16', repeats: 'weekly', days: ['SU'] } });
      await screen.findByText('No schedule in Rock for Manila on Wed 16 Dec under Events.');
      await act(async () => fireEvent.click(primary()));
      expect(screen.getByRole('alert')).toHaveTextContent('The runsheet was not created.');
      expect(screen.getByLabelText('Date')).toHaveValue('2026-12-20');
      await waitFor(() => expect(screen.getByRole('radio', { name: /New Year Eve Thanksgiving · 9:00 PM/ })).toBeChecked());

      await act(async () => fireEvent.click(primary()));
      expect(createService).toHaveBeenCalledTimes(2);
      expect(createService).toHaveBeenLastCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-20', templateId: 901, scheduleId: 600 });
      expect(scheduleCreates(createService)).toBe(1);
    });

    it('keeps that schedule when the reload fails, so the retry creates exactly one schedule', async () => {
      const getScheduleChoices = jest
        .fn()
        .mockResolvedValueOnce({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' })
        .mockResolvedValue({ ok: false, error: 'Could not load schedules from Rock. Try again.' });
      const createService = failedThenOk();
      setup({ actions: { getScheduleChoices, createService }, initialForm: entries });
      await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
      await act(async () => fireEvent.click(primary()));
      await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
      await screen.findByRole('button', { name: 'Try again' });
      expect(screen.getByRole('radio', { name: /New Year Eve Thanksgiving · 9:00 PM/ })).toBeChecked();

      await act(async () => fireEvent.click(primary()));
      expect(createService).toHaveBeenCalledTimes(2);
      expect(createService).toHaveBeenLastCalledWith({ campus: 'MNL', type: 'events', date: '2026-12-31', templateId: 901, scheduleId: 600 });
      expect(scheduleCreates(createService)).toBe(1);
    });
  });

  it('when a new-schedule request never answers, does not say nothing was created and reloads the list', async () => {
    const getScheduleChoices = jest.fn().mockResolvedValue({ ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' });
    const createService = jest.fn().mockRejectedValue(new Error('network'));
    setup({
      actions: { getScheduleChoices, createService },
      initialForm: { ...SUNDAY, type: 'events', date: '2026-12-31', schedule: 'new', name: 'New Year Eve Thanksgiving', startTime: '21:00', endTime: '23:30' },
    });
    await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
    await act(async () => fireEvent.click(primary()));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not confirm with Rock.');
    expect(alert).not.toHaveTextContent('Nothing was created');
    await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
  });

  it('keeps the newest schedule list when an older request for the same entries answers last', async () => {
    const added = { id: 600, name: 'New Year Eve Thanksgiving', time: '9PM', categoryId: 2 };
    const empty = { ok: true, choices: [], canAddSchedule: true, timeZone: 'Asia/Manila' };
    const pending: Array<(value: unknown) => void> = [];
    const getScheduleChoices = jest
      .fn()
      .mockResolvedValueOnce(empty)
      .mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const createService = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, code: 'runsheet_failed', message: 'The schedule was added to Rock, but the runsheet could not be created.', scheduleId: 600 })
      .mockResolvedValue({ ok: false, code: 'validation', fieldErrors: { schedule: 'That schedule is not in Rock for this date any more. Choose another.' } });
    setup({
      actions: { getScheduleChoices, createService },
      initialForm: { ...SUNDAY, type: 'events', date: '2026-12-31', schedule: 'new', name: 'New Year Eve Thanksgiving', startTime: '21:00', endTime: '23:30' },
    });
    await screen.findByText('No schedule in Rock for Manila on Thu 31 Dec under Events.');
    await act(async () => fireEvent.click(primary()));
    await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
    // The retry is refused while the first reload is still out, so a second reload starts.
    await act(async () => fireEvent.click(primary()));
    await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(3));
    await act(async () => pending[1]({ ...empty, choices: [added] }));
    await act(async () => pending[0](empty));
    expect(screen.getByRole('radio', { name: /New Year Eve Thanksgiving · 9:00 PM/ })).toBeInTheDocument();
  });

  it('reloads the list when the server says the chosen schedule is gone', async () => {
    const base = fixtureServiceActions();
    const getScheduleChoices = jest.fn(base.getScheduleChoices);
    setup(
      { actions: { getScheduleChoices, createService: async () => ({ ok: false, code: 'validation', fieldErrors: { schedule: 'gone' } }) }, initialForm: { ...SUNDAY, schedule: 's:501' } },
    );
    await waitFor(() => expect(radios()).toHaveLength(4));
    await act(async () => fireEvent.click(primary()));
    await waitFor(() => expect(getScheduleChoices).toHaveBeenCalledTimes(2));
  });

  it('names an in-progress create plainly', async () => {
    setup({ initialForm: { ...SUNDAY, schedule: 's:501' } }, async () => ({ ok: false, code: 'in_progress', message: 'Wait a moment, then check Services.' }));
    await waitFor(() => expect(radios()).toHaveLength(4));
    await act(async () => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent('This service is already being created.Wait a moment, then check Services.');
  });

  it('shows a schedule load failure with Try again', async () => {
    const getScheduleChoices = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Could not load schedules from Rock. Try again.' })
      .mockImplementation(fixtureServiceActions().getScheduleChoices);
    setup({ actions: { getScheduleChoices, createService: jest.fn() } });
    expect(await screen.findByText('Could not load schedules from Rock. Try again.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(radios()).toHaveLength(4));
    expect(getScheduleChoices).toHaveBeenCalledTimes(2);
  });

  it('starts from the default template of the type until the planner picks one', async () => {
    setup({ initialForm: { campus: 'MNL', type: 'sunday', date: '2026-12-20' } });
    const start = screen.getByLabelText('Start from') as HTMLSelectElement;
    expect(within(start).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Sunday Service template',
      'Youth Night template',
      'Empty runsheet',
    ]);
    expect(start.value).toBe('t:901');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'youth' } });
    expect(start.value).toBe('t:902');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'kids' } });
    expect(start.value).toBe('empty');
    fireEvent.change(start, { target: { value: 't:901' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'youth' } });
    expect(start.value).toBe('t:901');
    await waitFor(() => expect(screen.getByText('From Rock · Youth services')).toBeInTheDocument());
  });

  it('renders a slot after the Schedule group for later additions', () => {
    setup({ afterSchedule: ({ form }) => <p>Slot for {form.date}</p> });
    expect(screen.getByText('Slot for 2026-12-20')).toBeInTheDocument();
  });

  it('renders nothing for a person with no campus to plan', () => {
    const { container } = setup({ planning: [] });
    expect(container).toBeEmptyDOMElement();
  });
});
