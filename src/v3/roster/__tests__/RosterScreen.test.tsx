/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { RespondToAssignmentResult } from '@/lib/v3/roster/rosterModel';
import { FIXTURE_TODAY, volunteerAssignments } from '../fixtureData';
import { RosterScreen, type RosterScreenProps } from '../RosterScreen';
import { AssignmentSheets } from '../AssignmentSheets';
import { OFFLINE_REASON } from '../parts';
import { PAST_SERVICE_MESSAGE } from '../responseMessages';

type Deferred = { resolve: (r: RespondToAssignmentResult) => void; reject: (e: unknown) => void };

function deferredRespond() {
  const calls: { input: Parameters<RosterScreenProps['respond']>[0]; d: Deferred }[] = [];
  const respond = jest.fn(
    (input: Parameters<RosterScreenProps['respond']>[0]) =>
      new Promise<RespondToAssignmentResult>((resolve, reject) => {
        calls.push({ input, d: { resolve, reject } });
      }),
  );
  return { respond, calls };
}

function renderRoster(props: Partial<RosterScreenProps> = {}) {
  const { respond, calls } = deferredRespond();
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={props.respond ?? respond}
      online
      {...props}
    />,
  );
  return { respond, calls };
}

/** The list row for a service title (the row button's accessible name starts with its date). */
function row(title: string, nth = 0): HTMLElement {
  const item = screen
    .getAllByRole('listitem')
    .filter((li) => within(li).queryByText(title, { selector: '.v3-row-t' }))[nth];
  if (!item) throw new Error(`no row for ${title}`);
  return item;
}

/** A day in the month grid. */
function calDay(name: RegExp): HTMLElement {
  return within(screen.getByRole('group', { name: /^(December 2026|January 2027)$/ })).getByRole('button', { name });
}

const YOUTH = 'Favor Youth Night · 7:00 PM';
const XMAS = 'Christmas Eve Candlelight Service · 6:00 PM';

describe('Roster month grid and filters (M05, M11)', () => {
  it('marks each assignment solid, hollow or grey with a worded legend', () => {
    const { container } = render(
      <RosterScreen today={FIXTURE_TODAY} data={{ state: 'ready', assignments: volunteerAssignments() }} respond={jest.fn()} online />,
    );
    expect(screen.getByText('December 2026', { selector: '.v3-month-t' })).toBeInTheDocument();
    const day = (label: RegExp) => screen.getByRole('button', { name: label });
    expect(day(/^Today, Sunday 13 December: Sunday Service, confirmed$/).querySelector('.v3-mk-solid')).not.toBeNull();
    expect(day(/^Friday 18 December: Favor Youth Night, needs response$/).querySelector('.v3-mk-hollow')).not.toBeNull();
    expect(day(/^Sunday 27 December: Sunday Service, declined$/).querySelector('.v3-mk-grey')).not.toBeNull();
    const legend = container.querySelector('.v3-legend');
    expect(legend).toHaveTextContent('Confirmed');
    expect(legend).toHaveTextContent('Needs response');
    expect(legend).toHaveTextContent('Declined');
    // Days without assignments are not controls.
    expect(screen.queryByRole('button', { name: /14 December/ })).toBeNull();
  });

  it('tapping a marked day filters the list, and tapping it again clears it', () => {
    renderRoster();
    const day = calDay(/^Friday 18 December/);
    fireEvent.click(day);
    expect(day).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText(/·/, { selector: '.v3-row-t' }).map((n) => n.textContent)).toEqual([YOUTH]);
    expect(screen.getByRole('button', { name: /^Fri 18 Dec\s*, clear day$/ })).toBeInTheDocument();
    fireEvent.click(day);
    expect(day).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByText(/·/, { selector: '.v3-row-t' })).toHaveLength(7);
  });

  it('the status select filters, and a filter that matches nothing offers to show everything', () => {
    renderRoster();
    const select = screen.getByLabelText('Show');
    expect(within(select).getByRole('option', { name: 'Needs response (3)' })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'declined' } });
    expect(screen.getAllByText(/·/, { selector: '.v3-row-t' }).map((n) => n.textContent)).toEqual([
      'Sunday Service · 9:00 AM',
    ]);
    fireEvent.click(calDay(/^Friday 18 December/));
    expect(screen.getByText('No assignments match this filter.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all assignments' }));
    expect(select).toHaveValue('all');
    expect(calDay(/^Friday 18 December/)).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByText(/·/, { selector: '.v3-row-t' })).toHaveLength(7);
  });

  it('pages months within the loaded range only', () => {
    renderRoster({ months: { first: '2026-12', last: '2027-01' } });
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('January 2027', { selector: '.v3-month-t' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Sunday 3 January: Kids Church, confirmed$/ })).toBeInTheDocument();
  });

  it('says so when there are no assignments at all', () => {
    renderRoster({ data: { state: 'ready', assignments: [] } });
    expect(screen.getByText('No roster assignments yet.')).toBeInTheDocument();
  });

  it('shows the error with Try again when Rock could not be read', () => {
    const onReload = jest.fn();
    renderRoster({ data: { state: 'error' }, onReload });
    expect(screen.getByRole('alert')).toHaveTextContent('Your roster could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReload).toHaveBeenCalled();
  });
});

describe('Responding (M06-M10)', () => {
  it('leaves the other same-day assignment and its failure state untouched', async () => {
    const fixtures = volunteerAssignments();
    const first = fixtures[1];
    const other = { ...fixtures[3], date: first.date };
    const { calls } = renderRoster({ data: { state: 'ready', assignments: [first, other] } });
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, failureKind: 'temporary' }));
    expect(row(YOUTH)).toHaveTextContent('Response unconfirmed');
    const untouched = row(XMAS);
    expect(untouched).toHaveTextContent('Needs response');
    expect(untouched).not.toHaveTextContent('Response unconfirmed');
    expect(within(untouched).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps a changed assignment visible under the needs-response filter', async () => {
    const { calls } = renderRoster({ initial: { filter: { status: 'needs-response', day: null } } });
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Decline' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'confirmed', declineReasonId: null, failureKind: 'other', error: 'Changed; refresh.' }));
    expect(within(row(YOUTH)).getByText('Confirmed')).toBeInTheDocument();
    expect(within(row(YOUTH)).getByText(/refresh/i)).toBeInTheDocument();
  });

  it('announces an identical retry failure as a new event even when sending is batched', () => {
    const assignments = volunteerAssignments();
    const actions = { sheet: null, setSheet: jest.fn() } as any;
    const responses = { assignments, ui: {}, toast: null } as any;
    const { container, rerender } = render(<AssignmentSheets responses={responses} actions={actions} offline={false} />);
    const failure = () => ({ phase: 'failed', response: 'accept', reasonValueId: null, failureKind: 'temporary' });
    rerender(<AssignmentSheets responses={{ ...responses, ui: { 102: failure() } }} actions={actions} offline={false} />);
    const live = container.querySelector('[aria-live="assertive"]')!;
    const first = live.firstChild;
    expect(first).toHaveTextContent(/team leader/i);
    rerender(<AssignmentSheets responses={{ ...responses, ui: { 102: failure() } }} actions={actions} offline={false} />);
    expect(live.firstChild).toHaveTextContent(/team leader/i);
    expect(live.firstChild).not.toBe(first);
  });

  it('announces a failure once while another detail is open, without announcing on reopening', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    fireEvent.click(within(row(XMAS)).getByRole('button', { name: /Christmas Eve/ }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, failureKind: 'temporary' }));
    const dialog = screen.getByRole('dialog');
    const live = dialog.querySelector('[aria-live="assertive"]');
    expect(live).toHaveTextContent(/Favor Youth Night.*team leader/i);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    expect(screen.getByRole('dialog').querySelector('[aria-live="assertive"]')).toBeEmptyDOMElement();
    expect(screen.getByRole('dialog').querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
  });

  it('Accept locks the row while sending and shows Confirmed only after Rock confirms', async () => {
    const { respond, calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'accept', reasonValueId: null });

    const busy = within(row(YOUTH)).getByRole('button', { name: 'Sending to Rock' });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(within(row(YOUTH)).getByRole('button', { name: 'Decline' })).toBeDisabled();
    expect(within(row(YOUTH)).queryByText('Confirmed')).toBeNull();

    // A second tap while sending sends nothing.
    fireEvent.click(busy);
    expect(respond).toHaveBeenCalledTimes(1);

    await act(async () => calls[0].d.resolve({ success: true, status: 'confirmed', declineReasonId: null }));
    expect(within(row(YOUTH)).getByText('Confirmed')).toBeInTheDocument();
    expect(within(row(YOUTH)).queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('a response Rock did not take keeps the previous status and the buttons, so Accept sends it again (14.7)', async () => {
    const { respond, calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () =>
      calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, error: 'Rock did not record your response. Try again.' }),
    );
    expect(within(row(YOUTH)).getByText('Needs response')).toBeInTheDocument();
    expect(within(row(YOUTH)).getByText('Response unconfirmed')).toBeInTheDocument();
    expect(row(YOUTH)).toHaveTextContent(/team leader/i);
    expect(within(row(YOUTH)).getByRole('button', { name: 'Try again' })).toBeEnabled();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('dialog').querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));

    expect(within(row(YOUTH)).getByRole('button', { name: 'Decline' })).toBeEnabled();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    expect(respond).toHaveBeenLastCalledWith({ attendanceId: 102, response: 'accept', reasonValueId: null });
    await act(async () => calls[1].d.resolve({ success: true, status: 'confirmed', declineReasonId: null }));
    expect(within(row(YOUTH)).getByText('Confirmed')).toBeInTheDocument();
    expect(within(row(YOUTH)).queryByText('Response unconfirmed')).toBeNull();
  });

  it('keeps a refused cancel confirmed without row response buttons', async () => {
    const { calls } = renderRoster();
    const item = row('Sunday Service · 9:00 AM');
    fireEvent.click(within(item).getByRole('button', { name: /Sunday Service/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /no longer serve/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'confirmed', declineReasonId: null, failureKind: 'refused' }));
    expect(item).toHaveTextContent('Confirmed');
    expect(item).toHaveTextContent(/team leader/i);
    expect(within(item).queryByRole('button', { name: /^(Accept|Decline)$/ })).toBeNull();
  });

  it('shows refusal guidance on the row and sheet without a retry', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, failureKind: 'refused' }));
    expect(within(row(YOUTH)).getByText(/team leader/i)).toBeInTheDocument();
    expect(within(row(YOUTH)).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(within(row(YOUTH)).getByText('Needs response')).toBeInTheDocument();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    const dialog = screen.getByRole('dialog', { name: 'Favor Youth Night' });
    expect(dialog.querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
    expect(within(dialog).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps an applied write with a failed read-back unconfirmed and retryable', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    // This is the server result when the write succeeded but its read-back failed.
    await act(async () => calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, failureKind: 'temporary' }));
    const item = row(YOUTH);
    expect(within(item).getByText('Needs response')).toBeInTheDocument();
    expect(within(item).getByText('Response unconfirmed')).toBeInTheDocument();
    expect(within(item).queryByText(/response not (sent|saved)/i)).toBeNull();
    expect(within(item).getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(item.querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
  });

  it('a network failure is a failed send, not a confirmation', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () => calls[0].d.reject(new Error('fetch failed')));
    expect(within(row(YOUTH)).getByText('Needs response')).toBeInTheDocument();
    expect(within(row(YOUTH)).getByText('Response unconfirmed')).toBeInTheDocument();
  });

  it('the detail sheet shows the failure with Try again (M09)', async () => {
    const { respond, calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    const dialog = screen.getByRole('dialog', { name: 'Favor Youth Night' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));
    expect(within(dialog).getByRole('button', { name: 'Sending to Rock' })).toBeDisabled();
    await act(async () => calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null }));
    expect(dialog.querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
    expect(dialog.querySelector('.v3-asg-note')).toHaveTextContent(/could not confirm/i);
    expect(within(dialog).queryByText(/Your response is saved to the Rock roster/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(respond).toHaveBeenCalledTimes(2);
    await act(async () => calls[1].d.resolve({ success: true, status: 'confirmed', declineReasonId: null }));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByText('Confirmed')).toBeInTheDocument();
  });

  it('Decline asks for confirmation and sends no reason when the team does not ask for one', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Decline' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline this assignment?' });
    expect(within(dialog).queryByLabelText(/Reason/)).toBeNull();
    expect(respond).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'decline', reasonValueId: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Keep assignment closes the confirmation without sending', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Decline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep assignment' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(respond).not.toHaveBeenCalled();
  });

  it('a team that asks for a reason gets one, validated before anything is sent (M07)', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(row(XMAS)).getByRole('button', { name: 'Decline' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline this assignment?' });
    const group = within(dialog).getByRole('radiogroup', { name: /^Reason/ });
    const reasons = within(group).getAllByRole('radio');
    expect(reasons).toHaveLength(5);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).not.toBeEmptyDOMElement();
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(reasons[0]).not.toHaveAttribute('aria-invalid');
    expect(reasons[0]).toHaveFocus();

    fireEvent.click(reasons[1]);
    expect(reasons[1]).toBeChecked();
    expect(group).not.toHaveAttribute('aria-invalid');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 104, response: 'decline', reasonValueId: 2 });
  });

  it('confirmed assignments offer "I can no longer serve", which is a decline with confirmation', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(row('Kids Church · 9:00 AM')).getByRole('button', { name: /Kids Church/ }));
    fireEvent.click(screen.getByRole('button', { name: 'I can no longer serve' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline this assignment?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 106, response: 'cancel', reasonValueId: null });
    // Back on the detail sheet, which now reads Sending to Rock.
    expect(screen.getByRole('dialog', { name: 'Kids Church' })).toHaveTextContent('Sending to Rock');
  });

  it('declined assignments offer "Accept instead"', () => {
    const { respond } = renderRoster();
    fireEvent.click(within(row('Sunday Service · 9:00 AM', 1)).getByRole('button', { name: /Sunday Service/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept instead' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 105, response: 'accept', reasonValueId: null });
  });

  it('offline disables Accept and Decline with the reason (M10)', () => {
    renderRoster({ online: false });
    expect(screen.getByRole('status')).toHaveTextContent('Offline.');
    const accept = within(row(YOUTH)).getByRole('button', { name: 'Accept' });
    const decline = within(row(YOUTH)).getByRole('button', { name: 'Decline' });
    expect(accept).toBeDisabled();
    expect(decline).toBeDisabled();
    expect(accept).toHaveAccessibleDescription(OFFLINE_REASON);
    expect(decline).toHaveAccessibleDescription(OFFLINE_REASON);
  });
});

describe('Offline in the sheets (M10)', () => {
  it('the decline confirmation cannot send while offline, and says why', () => {
    const { respond } = renderRoster({
      online: false,
      initial: { sheet: { kind: 'decline', id: 102, response: 'decline', from: 'row' } },
    });
    const dialog = screen.getByRole('dialog', { name: 'Decline this assignment?' });
    const decline = within(dialog).getByRole('button', { name: 'Decline' });
    expect(decline).toBeDisabled();
    expect(decline).toHaveAccessibleDescription(OFFLINE_REASON);
    fireEvent.click(decline);
    expect(respond).not.toHaveBeenCalled();
  });

  it('the detail sheet footer and Try again are disabled with the reason', () => {
    const { respond } = renderRoster({
      online: false,
      initial: {
        sheet: { kind: 'detail', id: 102 },
        ui: { 102: { phase: 'failed', response: 'accept', reasonValueId: null, error: 'x' } },
      },
    });
    const dialog = screen.getByRole('dialog', { name: 'Favor Youth Night' });
    for (const name of ['Decline', 'Accept', 'Try again']) {
      const button = within(dialog).getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(OFFLINE_REASON);
      fireEvent.click(button);
    }
    expect(respond).not.toHaveBeenCalled();
  });
});

describe('What a failed response shows', () => {
  it('a failed "I can no longer serve" keeps Confirmed and retries the cancel', async () => {
    const { respond, calls } = renderRoster();
    fireEvent.click(within(row('Kids Church · 9:00 AM')).getByRole('button', { name: /Kids Church/ }));
    fireEvent.click(screen.getByRole('button', { name: 'I can no longer serve' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Decline this assignment?' })).getByRole('button', { name: 'Decline' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'confirmed', declineReasonId: null }));
    const dialog = screen.getByRole('dialog', { name: 'Kids Church' });
    expect(within(dialog).getByText('Confirmed')).toBeInTheDocument();
    expect(dialog.querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(respond).toHaveBeenLastCalledWith({ attendanceId: 106, response: 'cancel', reasonValueId: null });
  });

  it('a failed accept shows the status Rock read back, never the one asked for', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () => calls[0].d.resolve({ success: false, status: 'declined', declineReasonId: null }));
    expect(within(row(YOUTH)).getByText('Declined')).toBeInTheDocument();
    expect(within(row(YOUTH)).queryByText('Confirmed')).toBeNull();
    expect(within(row(YOUTH)).getByText('Response unconfirmed')).toBeInTheDocument();
  });

  it('a server message replaces the generic text on the row, and no Try again is offered', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () =>
      calls[0].d.resolve({
        success: false,
        status: 'confirmed',
        declineReasonId: null,
        failureKind: 'other',
        error: 'This assignment has already changed. Refresh to see where it stands.',
      }),
    );
    expect(within(row(YOUTH)).getByText('Confirmed')).toBeInTheDocument();
    expect(row(YOUTH).querySelector('.v3-asg-note')).toHaveTextContent(/already changed/);
    expect(within(row(YOUTH)).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('a past service shows the server message on the row, keeps Needs response and offers no Try again', async () => {
    const { calls } = renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: 'Accept' }));
    await act(async () =>
      calls[0].d.resolve({ success: false, status: 'needs-response', declineReasonId: null, failureKind: 'other', error: PAST_SERVICE_MESSAGE }),
    );
    expect(within(row(YOUTH)).getByText('Needs response')).toBeInTheDocument();
    expect(row(YOUTH).querySelector('.v3-asg-note')).toHaveTextContent(/already happened/);
    expect(within(row(YOUTH)).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('a refused cancel on a confirmed row keeps Confirmed and offers no Try again', () => {
    renderRoster({
      initial: { ui: { 106: { phase: 'failed', response: 'cancel', reasonValueId: null, error: '', failureKind: 'refused' } } },
    });
    const item = row('Kids Church · 9:00 AM');
    expect(within(item).getByText('Confirmed')).toBeInTheDocument();
    expect(within(item).getByText('Response not saved')).toBeInTheDocument();
    expect(item.querySelector('.v3-asg-note')).toHaveTextContent(/team leader/i);
    expect(within(item).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('paging to another month clears a tapped day from the other month', () => {
    renderRoster();
    fireEvent.click(calDay(/^Friday 18 December/));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.queryByRole('button', { name: /clear day/ })).toBeNull();
    expect(screen.getAllByText(/·/, { selector: '.v3-row-t' })).toHaveLength(7);
  });
});

describe('Detail sheet runsheet link', () => {
  it('links the runsheet when one exists and may be viewed (M06)', () => {
    renderRoster();
    fireEvent.click(within(row(XMAS)).getByRole('button', { name: /Christmas Eve/ }));
    const dialog = screen.getByRole('dialog', { name: 'Christmas Eve Candlelight Service' });
    expect(within(dialog).getByRole('link', { name: 'Open runsheet' })).toHaveAttribute('href', '/services/4124');
    expect(within(dialog).queryByText('No runsheet has been created for this service.')).toBeNull();
    expect(within(dialog).getByText('Audio Assistant, Wireless and Stage Patch')).toBeInTheDocument();
    expect(within(dialog).getByText('3:00 PM')).toBeInTheDocument();
    expect(within(dialog).getByText('Main Auditorium, Manila')).toBeInTheDocument();
  });

  it('says no runsheet was created otherwise, with no link (M08)', () => {
    renderRoster();
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    const dialog = screen.getByRole('dialog', { name: 'Favor Youth Night' });
    expect(within(dialog).queryByRole('link')).toBeNull();
    expect(within(dialog).getByText('No runsheet has been created for this service.')).toBeInTheDocument();
  });

  it('leaves out the call time when Rock has none', () => {
    const list = volunteerAssignments().map((a) => ({ ...a, callTime: null }));
    renderRoster({ data: { state: 'ready', assignments: list } });
    fireEvent.click(within(row(YOUTH)).getByRole('button', { name: /Favor Youth Night/ }));
    expect(within(screen.getByRole('dialog')).queryByText('Call time')).toBeNull();
  });
});
