/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { RespondToAssignmentResult } from '@/lib/v3/roster/rosterModel';
import { FIXTURE_TODAY, plannerAssignments, volunteerAssignments } from '@/v3/roster/fixtureData';
import { OFFLINE_REASON } from '@/v3/roster/parts';
import { HomeScreen, type HomeScreenProps } from '../HomeScreen';
import type { HomeChange, HomeService } from '../types';

const SERVICES: HomeService[] = [
  { id: 1, date: '2026-12-13', title: 'Sunday Service · 9:00 AM', meta: 'Main Auditorium', changed: 'Changed 12 min ago', href: '/services/1' },
  { id: 2, date: '2026-12-20', title: 'Sunday Service · 11:00 AM', youServe: 'FOH Engineer', unfilled: 2, href: '/services/2' },
  { id: 3, date: '2026-12-12', title: 'Yesterday', href: '/services/3' },
  { id: 4, date: '2026-12-21', title: 'Later 2', teamOnly: 'Grow', href: '/services/4' },
  { id: 5, date: '2026-12-22', title: 'Later 3', href: '/services/5' },
  { id: 6, date: '2026-12-23', title: 'Later 4', href: '/services/6' },
  { id: 7, date: '2026-12-24', title: 'Later 5', href: '/services/7' },
];
const CHANGES: HomeChange[] = [{ id: 1, title: 'Sunday Service · 9:00 AM', summary: 'Sermon is now 45 min.', href: '/services/1' }];

function renderHome(props: Partial<HomeScreenProps> = {}) {
  const respond = jest.fn<Promise<RespondToAssignmentResult>, [unknown]>(() => new Promise(() => undefined));
  const view = render(
    <HomeScreen
      today={FIXTURE_TODAY}
      campusName="Manila"
      canPlan={false}
      roster={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={respond}
      services={{ state: 'ready', items: SERVICES }}
      changes={{ state: 'ready', items: CHANGES }}
      online
      {...props}
    />,
  );
  return { ...view, respond };
}

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('Home order per persona (SPEC section 5)', () => {
  it('volunteer: serving first, then changes, with services they can view at the side (M01, D02)', () => {
    const { container } = renderHome();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home');
    expect(screen.getByText('Sunday 13 December · Manila')).toBeInTheDocument();
    expect(headings()).toEqual(['Your serving', 'Changed since you last looked', 'Services you can view']);
    expect(container.querySelector('.v3-side')).toHaveTextContent('Services you can view');
    expect(screen.getByRole('link', { name: 'All services' })).toHaveAttribute('href', '/services');
    expect(screen.queryByRole('link', { name: /New service/ })).toBeNull();
    // Volunteers also see their confirmed assignments coming up.
    const serving = screen.getByRole('region', { name: 'Your serving' });
    expect(within(serving).getByRole('heading', { name: 'Coming up', level: 3 })).toBeInTheDocument();
  });

  it('planner who serves: planning first, serving at the side, and a serving strip for phones (M02, D01)', () => {
    const { container } = renderHome({ canPlan: true, roster: { state: 'ready', assignments: plannerAssignments() } });
    expect(headings()).toEqual(['Services you plan', 'Changed since you last looked', 'Your serving']);
    expect(screen.getByRole('link', { name: /New service/ })).toHaveAttribute('href', '/services?new=1');
    const strip = container.querySelector('.v3-serve-strip');
    expect(strip).toHaveAttribute('href', '/roster');
    expect(strip).toHaveTextContent('Your serving · Today 9:00 AM');
    expect(strip).toHaveTextContent('1 more needs your response');
    // On phones the strip replaces the side serving section.
    expect(container.querySelector('.v3-side section')).toHaveClass('v3-only-desk');
    // Planners do not get the Coming up list.
    const serving = screen.getByRole('region', { name: 'Your serving' });
    expect(within(serving).queryByRole('heading', { name: 'Coming up', level: 3 })).toBeNull();
  });

  it('planner with no assignments: services they plan, then the empty serving section, no strip (M04)', () => {
    const { container } = renderHome({ canPlan: true, roster: { state: 'ready', assignments: [] }, changes: { state: 'ready', items: [] } });
    expect(headings()).toEqual(['Services you plan', 'Your serving']);
    expect(container.querySelector('.v3-serve-strip')).toBeNull();
    expect(container.querySelector('.v3-side section')).not.toHaveClass('v3-only-desk');
    expect(screen.getByText('No upcoming assignments.')).toBeInTheDocument();
  });

  it('view only: empty serving, changes, services they can view (M03)', () => {
    renderHome({ roster: { state: 'ready', assignments: [] } });
    expect(headings()).toEqual(['Your serving', 'Changed since you last looked', 'Services you can view']);
    expect(screen.getByText('No upcoming assignments.')).toBeInTheDocument();
  });
});

describe('Next assignment card', () => {
  it('has Open runsheet as its one primary action when no response is needed', () => {
    renderHome();
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    expect(within(card).getByText('Today · 9:00 AM')).toBeInTheDocument();
    expect(within(card).getByText('Confirmed')).toBeInTheDocument();
    expect(within(card).getByText('Call time 7:30 AM')).toBeInTheDocument();
    expect(within(card).getByText('Main Auditorium, Manila')).toBeInTheDocument();
    const open = within(card).getByRole('link', { name: 'Open runsheet' });
    expect(open).toHaveAttribute('href', '/services/4101');
    expect(open).toHaveClass('v3-btn-primary');
    expect(within(card).queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(card.querySelectorAll('.v3-btn-primary')).toHaveLength(1);
  });

  it('has Accept as its one primary action when a response is needed', () => {
    const [, youth] = volunteerAssignments();
    renderHome({ roster: { state: 'ready', assignments: [youth] } });
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    expect(within(card).getByText('Fri 18 Dec · 7:00 PM')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Accept' })).toHaveClass('v3-btn-primary');
    expect(within(card).getByRole('button', { name: 'Decline' })).not.toHaveClass('v3-btn-primary');
    expect(within(card).queryByRole('link', { name: 'Open runsheet' })).toBeNull();
    expect(card.querySelectorAll('.v3-btn-primary')).toHaveLength(1);
  });

  it('has no runsheet action when there is no runsheet to open', () => {
    const [today] = volunteerAssignments();
    renderHome({ roster: { state: 'ready', assignments: [{ ...today, runsheet: null }] } });
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    expect(within(card).queryByRole('link')).toBeNull();
    expect(within(card).getByRole('button', { name: 'Details' })).toBeInTheDocument();
  });

  it('a cancel in flight keeps the confirmed layout and does not read as an accept', () => {
    renderHome({ initial: { ui: { 101: { phase: 'sending', response: 'cancel', reasonValueId: null } } } });
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    expect(within(card).getByRole('link', { name: 'Open runsheet' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^(Accept|Decline|Sending to Rock)$/ })).toBeNull();
    expect(within(card).getByText('Sending to Rock')).toBeInTheDocument();
  });

  it('a decline in flight shows Sending to Rock on Decline, not on Accept', () => {
    const [, youth] = volunteerAssignments();
    renderHome({
      roster: { state: 'ready', assignments: [youth] },
      initial: { ui: { [youth.attendanceId]: { phase: 'sending', response: 'decline', reasonValueId: null } } },
    });
    const card = screen.getByRole('article', { name: 'Your next assignment' });
    const accept = within(card).getByRole('button', { name: 'Accept' });
    expect(accept).not.toHaveAttribute('aria-busy');
    expect(accept).toBeDisabled();
    expect(within(card).getByRole('button', { name: 'Sending to Rock' })).toHaveAttribute('aria-busy', 'true');
  });

  it('Details opens the detail sheet', () => {
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('dialog', { name: 'Sunday Service' })).toBeInTheDocument();
  });
});

describe('Needs your response', () => {
  it('keeps a failed changed assignment visible for planners with the read-back status', async () => {
    const respond = jest.fn(async (): Promise<RespondToAssignmentResult> => ({ success: false, status: 'confirmed', declineReasonId: null, failureKind: 'other', error: 'Changed; refresh.' }));
    const { container } = renderHome({ canPlan: true, respond });
    const item = screen.getAllByRole('listitem').find((li) => li.textContent?.includes('Favor Youth Night'))!;
    fireEvent.click(within(item).getByRole('button', { name: 'Decline' }));
    await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' })));
    const changed = screen.getAllByRole('listitem').find((li) => li.textContent?.includes('Favor Youth Night'))!;
    expect(changed).toHaveTextContent('Confirmed');
    expect(changed).toHaveTextContent(/refresh/i);
    expect(container.querySelector('.v3-serve-strip')).toBeNull();
    expect(screen.getByRole('region', { name: 'Your serving' })).not.toHaveClass('v3-only-desk');
  });

  it('lists the other assignments that need a response, each with Accept and Decline', () => {
    renderHome();
    const heading = screen.getByRole('heading', { name: 'Needs your response (3)' });
    const list = heading.nextElementSibling as HTMLElement;
    expect(within(list).getAllByRole('button', { name: 'Accept' })).toHaveLength(3);
    expect(within(list).getAllByRole('button', { name: 'Decline' })).toHaveLength(3);
  });

  it('accepting sends to Rock and shows Confirmed only when Rock says so', async () => {
    let finish: (r: RespondToAssignmentResult) => void = () => undefined;
    const respond = jest.fn(() => new Promise<RespondToAssignmentResult>((resolve) => (finish = resolve)));
    renderHome({ respond });
    const list = screen.getByRole('heading', { name: 'Needs your response (3)' }).nextElementSibling as HTMLElement;
    fireEvent.click(within(list).getAllByRole('button', { name: 'Accept' })[0]);
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'accept', reasonValueId: null });
    expect(within(list).getByRole('button', { name: 'Sending to Rock' })).toBeInTheDocument();
    await act(async () => finish({ success: true, status: 'confirmed', declineReasonId: null }));
    // Confirmed, it leaves Needs your response.
    expect(screen.getByRole('heading', { name: 'Needs your response (2)' })).toBeInTheDocument();
  });

  it('a failed accept that Rock read back as declined stays on Home without response buttons', async () => {
    const respond = jest.fn(async (): Promise<RespondToAssignmentResult> => ({ success: false, status: 'declined', declineReasonId: null, error: 'Rock did not confirm your response.' }));
    renderHome({ respond });
    const list = screen.getByRole('heading', { name: 'Needs your response (3)' }).nextElementSibling as HTMLElement;
    await act(async () => fireEvent.click(within(list).getAllByRole('button', { name: 'Accept' })[0]));
    expect(screen.getByRole('heading', { name: 'Needs your response (2)' })).toBeInTheDocument();
    const issues = screen.getByRole('heading', { name: 'Response issues' }).nextElementSibling as HTMLElement;
    expect(within(issues).getByText('Response unconfirmed')).toBeInTheDocument();
    expect(within(issues).queryByRole('button', { name: /^(Accept|Decline)$/ })).toBeNull();
    expect(within(issues).getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it.each([false, true])('keeps a failed confirmed cancel out of Needs your response for planner=%s', (canPlan) => {
    const assignments = volunteerAssignments();
    const confirmed = assignments.find((a) => a.attendanceId === 106)!;
    renderHome({ canPlan, roster: { state: 'ready', assignments: [assignments[0], confirmed] }, initial: { ui: { 106: { phase: 'failed', response: 'cancel', reasonValueId: null, error: '', failureKind: 'refused' } } } });
    expect(screen.queryByRole('heading', { name: /Needs your response/ })).toBeNull();
    const issues = screen.getByRole('heading', { name: 'Response issues' }).nextElementSibling as HTMLElement;
    expect(issues).toHaveTextContent('Confirmed');
    expect(issues).toHaveTextContent(/team leader/i);
    expect(within(issues).queryByRole('button', { name: /^(Accept|Decline)$/ })).toBeNull();
  });

  it('explains why retry is disabled for an offline failed confirmed response', () => {
    const assignments = volunteerAssignments();
    renderHome({ online: false, roster: { state: 'ready', assignments: [assignments[0], assignments.find((a) => a.attendanceId === 106)!] }, initial: { ui: { 106: { phase: 'failed', response: 'cancel', reasonValueId: null, error: '', failureKind: 'temporary' } } } });
    const issues = screen.getByRole('heading', { name: 'Response issues' }).parentElement!;
    const retry = within(issues).getByRole('button', { name: 'Try again' });
    expect(retry).toBeDisabled();
    expect(retry).toHaveAccessibleDescription(OFFLINE_REASON);
  });

  it('offline disables Accept and Decline with the reason (M10)', () => {
    const [, youth] = volunteerAssignments();
    renderHome({ online: false, roster: { state: 'ready', assignments: [youth, ...volunteerAssignments().slice(2, 4)] } });
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Showing what was last confirmed.');
    const buttons = screen.getAllByRole('button', { name: /^(Accept|Decline)$/ });
    expect(buttons.length).toBe(6);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(OFFLINE_REASON);
    }
  });
});

describe('Services and changes', () => {
  it('groups upcoming services into Today and at most four later ones, with their flags', () => {
    renderHome();
    const section = screen.getByRole('region', { name: 'Services you can view' });
    expect(within(section).getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    const links = within(section).getAllByRole('link').filter((l) => l.getAttribute('href')?.startsWith('/services/'));
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/services/1', '/services/2', '/services/4', '/services/5', '/services/6']);
    expect(within(section).getByText('Changed 12 min ago')).toBeInTheDocument();
    expect(within(section).getByText('You serve: FOH Engineer')).toBeInTheDocument();
    expect(within(section).getByText('2 key roles unfilled')).toBeInTheDocument();
    expect(within(section).getByText('Grow team only')).toBeInTheDocument();
  });

  it('shows changes only when there are unseen ones', () => {
    renderHome({ changes: { state: 'ready', items: [] } });
    expect(screen.queryByRole('heading', { name: 'Changed since you last looked' })).toBeNull();
  });

  it('links each change to its service', () => {
    renderHome();
    const section = screen.getByRole('region', { name: 'Changed since you last looked' });
    expect(within(section).getByRole('link', { name: /Sermon is now 45 min/ })).toHaveAttribute('href', '/services/1');
  });

  it('empty services give the next step for the role', () => {
    renderHome({ services: { state: 'ready', items: [] } });
    expect(screen.getByText('Runsheets for your campus show here when a planner creates them.')).toBeInTheDocument();
  });

  it('a failed section shows its own error with Try again and leaves the rest of Home', () => {
    const onReload = jest.fn();
    renderHome({ services: { state: 'error' }, onReload });
    expect(screen.getByRole('alert')).toHaveTextContent('Services could not be loaded.');
    expect(screen.getByRole('article', { name: 'Your next assignment' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('failed change reads show the changes error with Try again, never an empty changes list', () => {
    const onReload = jest.fn();
    renderHome({ changes: { state: 'error' }, onReload });
    const section = screen.getByRole('region', { name: 'Changed since you last looked' });
    expect(within(section).getByRole('alert')).toHaveTextContent('Changes could not be loaded.');
    expect(within(section).queryAllByRole('link')).toHaveLength(0);
    fireEvent.click(within(section).getByRole('button', { name: 'Try again' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('partly failed change reads keep the changes that loaded and say some are missing', () => {
    const onReload = jest.fn();
    renderHome({ changes: { state: 'ready', items: CHANGES, incomplete: true }, onReload });
    const section = screen.getByRole('region', { name: 'Changed since you last looked' });
    expect(within(section).getByRole('link', { name: /Sermon is now 45 min/ })).toHaveAttribute('href', '/services/1');
    expect(within(section).getByRole('alert')).toHaveTextContent('Changes for some services could not be loaded.');
    fireEvent.click(within(section).getByRole('button', { name: 'Try again' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('an incomplete read with no loaded changes still says some are missing', () => {
    renderHome({ changes: { state: 'ready', items: [], incomplete: true } });
    const section = screen.getByRole('region', { name: 'Changed since you last looked' });
    expect(within(section).getByRole('alert')).toHaveTextContent('Changes could not be loaded.');
  });

  it('a complete changes list shows no error', () => {
    renderHome();
    const section = screen.getByRole('region', { name: 'Changed since you last looked' });
    expect(within(section).queryByRole('alert')).toBeNull();
  });

  it('a failed roster read shows its error in the serving section', () => {
    renderHome({ roster: { state: 'error' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Your roster could not be loaded.');
    expect(screen.queryByRole('article')).toBeNull();
  });
});
