/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import type { WorkspaceActions } from '../types';

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

function setup(props: Partial<ServiceWorkspaceProps> & { plan?: ServicePlan } = {}) {
  const plan = props.plan ?? fixturePlan({ canEdit: true });
  const actions = 'actions' in props ? props.actions : plan.canEdit ? spyActions(plan) : undefined;
  const utils = render(<ServiceWorkspace {...HEADING} songs={FIXTURE_SONGS} offline={false} {...props} plan={plan} actions={actions} />);
  return { ...utils, plan, actions };
}

function spyActions(plan: ServicePlan): WorkspaceActions {
  const base = fixtureActions(plan);
  return {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) =>
  within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);

async function openActivityMenu(title: string) {
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  return screen.getByRole('menu', { name: `More actions for ${title}` });
}

describe('timeline content', () => {
  it('shows start, duration, title, people and one line under each collapsed activity', () => {
    setup();
    const huddle = rowButton('Runsheet Huddle');
    expect(huddle).toHaveTextContent('8:00 AM');
    expect(huddle).toHaveTextContent('10 min');
    expect(huddle).toHaveTextContent('Mara Santos');
    expect(huddle).toHaveTextContent('Service Producer walks the full flow');
    expect(rowButton('Fast Songs')).toHaveTextContent('9:00 AM15 minFast SongsAna Lopez, Carlo MendozaMorning Mercies · Higher Than the Hills · Alive in Us');
    expect(screen.getByText('Planned end 10:46 AM')).toBeInTheDocument();
  });

  it('expands several activities at once with aria-expanded, showing songs and team notes', () => {
    setup();
    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(rowButton('MC1'));
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    expect(rowButton('MC1')).toHaveAttribute('aria-expanded', 'true');
    expect(rowButton('Doors Open')).toHaveAttribute('aria-expanded', 'false');
    const fast = rowButton('Fast Songs').closest('li')!;
    expect(within(fast).getByText('Key G · 128 BPM')).toBeInTheDocument();
    expect(within(fast).getByText('Main instrument').closest('div')).toHaveTextContent('Electric guitar lead, full band');
    fireEvent.click(rowButton('Fast Songs'));
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'false');
    expect(rowButton('MC1')).toHaveAttribute('aria-expanded', 'true');
  });

  it('marks changed activities and counts unseen changes', () => {
    const onMarkSeen = jest.fn();
    setup({ changes: fixtureChanges(onMarkSeen) });
    expect(screen.getByText('4 changes since you last opened. Latest 12 min ago.')).toBeInTheDocument();
    expect(rowButton('MC2')).toHaveTextContent('Changed 29 min ago: Detail updated');
    expect(rowButton('Ministry Time and Salvation Altar Call')).toHaveTextContent('Starts 10:29 AM, was 10:26 AM');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as seen' }));
    expect(onMarkSeen).toHaveBeenCalled();
    const side = screen.getByRole('complementary', { name: 'Service context' });
    expect(within(side).getByRole('region', { name: 'Recent changes' })).toHaveTextContent('SermonDuration 42 min to 45 min · Paolo Reyes, 12 min ago');
  });
});

describe('planner controls', () => {
  it('renders no edit controls for viewers and volunteers', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    fireEvent.click(rowButton('Fast Songs'));
    expect(screen.queryByRole('button', { name: /Add below|Add activity|^Edit$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument();
    expect(rowButton('Fast Songs').closest('li')).toHaveTextContent('Electric guitar lead, full band');
  });

  it('renders no edit controls when the plan is editable but no actions are wired', () => {
    setup({ actions: undefined });
    fireEvent.click(rowButton('Fast Songs'));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
  });

  it('offers Edit only with an editor, plus Add below and Move up, Move down, Duplicate, Delete', async () => {
    const renderEditor = jest.fn((activity, close) => (
      <button type="button" onClick={close}>
        Close editor for {activity.titleText}
      </button>
    ));
    setup({ renderEditor });
    fireEvent.click(rowButton('Runsheet Huddle'));
    const menu = await openActivityMenu('Runsheet Huddle');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Move up', 'Move down', 'Duplicate', 'Delete']);
    expect(items[0]).toHaveAttribute('aria-disabled', 'true');
    expect(items[1]).not.toHaveAttribute('aria-disabled');
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toHaveTextContent('Close editor for Runsheet Huddle');
    expect(screen.queryByRole('complementary', { name: 'Service context' })).not.toBeInTheDocument();
  });

  it('hides Edit when there is no editor to open', () => {
    setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    expect(screen.getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('disables Move down on the last activity', async () => {
    setup();
    fireEvent.click(rowButton('Wrap-up and Announcements'));
    const menu = await openActivityMenu('Wrap-up and Announcements');
    expect(within(menu).getByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('moves an activity down and re-times the plan', async () => {
    const { actions } = setup();
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(actions!.moveActivity).toHaveBeenCalledWith({ itemId: 1, direction: 'down' }));
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['All-In Huddle', 'Runsheet Huddle']));
    expect(rowButton('All-In Huddle')).toHaveTextContent('8:00 AM');
    expect(rowButton('Runsheet Huddle')).toHaveTextContent('8:15 AM');
    expect(actions!.refresh).toHaveBeenCalled();
  });

  it('leaves the plan as it was and says so when a move fails', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    (actions.moveActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    setup({ plan, actions });
    fireEvent.click(rowButton('Runsheet Huddle'));
    fireEvent.click(within(await openActivityMenu('Runsheet Huddle')).getByRole('menuitem', { name: 'Move down' }));
    expect(await screen.findByText('Could not move "Runsheet Huddle". Failed to save changes to Rock.')).toBeInTheDocument();
    expect(titles().slice(0, 2)).toEqual(['Runsheet Huddle', 'All-In Huddle']);
    expect(actions.refresh).not.toHaveBeenCalled();
  });

  it('duplicates directly below and adds a new activity below', async () => {
    const { actions } = setup();
    fireEvent.click(rowButton('MC1'));
    fireEvent.click(within(await openActivityMenu('MC1')).getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(titles().filter((t) => t === 'MC1')).toHaveLength(2));
    expect(actions!.duplicateActivity).toHaveBeenCalledWith({ itemId: 7 });
    const mc1 = titles().indexOf('MC1');
    expect(titles()[mc1 + 1]).toBe('MC1');

    fireEvent.click(rowButton('Fast Songs'));
    fireEvent.click(within(rowButton('Fast Songs').closest('li')!).getByRole('button', { name: 'Add below' }));
    await waitFor(() => expect(actions!.addActivity).toHaveBeenCalledWith({ afterItemId: ACT.fastSongs, title: 'New activity', durationMinutes: 5 }));
    await waitFor(() => expect(titles()[titles().indexOf('Fast Songs') + 1]).toBe('New activity'));
  });

  it('confirms a delete, then offers Undo that brings the activity back in place', async () => {
    const { actions } = setup();
    fireEvent.click(rowButton('Just A Minute'));
    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this activity?' });
    expect(dialog).toHaveTextContent('Just A Minute, 1 min. Activities after it move 1 min earlier.');
    expect(actions!.deleteActivity).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(titles()).toContain('Just A Minute');

    fireEvent.click(within(await openActivityMenu('Just A Minute')).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await waitFor(() => expect(titles()).not.toContain('Just A Minute'));
    expect(actions!.deleteActivity).toHaveBeenCalledWith({ itemId: ACT.justAMinute });
    expect(rowButton('Sermon')).toHaveTextContent('9:43 AM');
    expect(screen.getByText('"Just A Minute" deleted.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(titles()).toContain('Just A Minute'));
    expect(actions!.restoreActivity).toHaveBeenCalledWith({ snapshot: expect.objectContaining({ afterItemId: ACT.mc2, position: 9 }) });
    expect(titles().indexOf('Just A Minute')).toBe(titles().indexOf('MC2') + 1);
    expect(rowButton('Sermon')).toHaveTextContent('9:44 AM');
  });

  it('opens straight to the delete confirmation when asked (M39)', () => {
    setup({ initial: { confirmDelete: ACT.justAMinute } });
    expect(screen.getByRole('dialog', { name: 'Delete this activity?' })).toBeInTheDocument();
  });
});

describe('team views', () => {
  function rect(top: number, height = 60) {
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  }

  it('mutes activities with nothing for the team, never hides or reorders, keeps expanded ones open', async () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    fireEvent.click(rowButton('Fast Songs'));
    const before = titles();
    const viewButton = screen.getByRole('button', { name: 'View: All' });
    fireEvent.click(viewButton);
    const menu = screen.getByRole('menu', { name: 'View: All' });
    expect(within(menu).getAllByRole('menuitemradio').map((o) => o.textContent)).toEqual(['All', 'Platform', 'Band', 'Screens', 'Broadcast', 'Lighting', 'Audio']);
    expect(menu).toHaveTextContent('Other teams stay in place, shown lighter.');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Lighting' }));

    const button = screen.getByRole('button', { name: 'View: Lighting' });
    expect(button).toHaveFocus();
    expect(titles()).toEqual(before);
    expect(rowButton('Runsheet Huddle').closest('li')).toHaveClass('v3-act-quiet');
    expect(rowButton('Doors Open').closest('li')).not.toHaveClass('v3-act-quiet');
    expect(rowButton('Doors Open')).toHaveTextContent('Lighting: Warm wash, house 80%');
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    const fast = rowButton('Fast Songs').closest('li')!;
    expect(within(fast).getByText('Lighting', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-hit');
    expect(within(fast).getByText('Audio', { selector: 'dt' }).parentElement).toHaveClass('v3-ws-dim');
  });

  it('keeps the first visible activity where it was when the view changes', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    const scrollBy = jest.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    const header = document.querySelector('header')!;
    jest.spyOn(header, 'getBoundingClientRect').mockReturnValue(rect(0, 60));
    // Before the switch, MC1 (the 7th row) is the first row below the header, 20px down.
    const lis = Array.from(flow().children) as HTMLElement[];
    let top = -380;
    lis.forEach((li) => {
      const at = top;
      jest.spyOn(li, 'getBoundingClientRect').mockImplementation(() => rect(at));
      top += 64;
    });
    const mc1 = rowButton('MC1').closest('li')!;
    const mc1Top = lis.indexOf(mc1) * 64 - 380;
    expect(mc1Top).toBe(4);
    // After the switch quiet rows are shorter, so MC1 sits 30px higher until scrolled back.
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    jest
      .spyOn(mc1, 'getBoundingClientRect')
      .mockImplementationOnce(() => rect(mc1Top))
      .mockImplementation(() => rect(mc1Top - 30));
    act(() => {
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Broadcast' }));
    });
    expect(scrollBy).toHaveBeenCalledWith(0, -30);
  });
});

describe('key roles', () => {
  const side = () => screen.getByRole('complementary', { name: 'Service context' });

  it('shows Rock-linked roles with pickers for editors online', () => {
    const onChangeRole = jest.fn();
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Key roles 8 of 10 filled');
    expect(roles).toHaveTextContent('From Rock roster');
    fireEvent.click(within(roles).getByRole('button', { name: 'Security Lead: Unfilled. Change' }));
    const menu = screen.getByRole('menu', { name: 'Security Lead: Unfilled. Change' });
    expect(menu).toHaveTextContent('Members of this role in Rock. Saved to the Rock roster.');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Liza Ramos' }));
    expect(onChangeRole).toHaveBeenCalledWith('Security Lead', 'Liza Ramos');
  });

  it('does not let roles change offline, and says why', () => {
    setup({ roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn(), offline: true });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(within(roles).queryByRole('button')).not.toBeInTheDocument();
    expect(roles).toHaveTextContent('Roles cannot be changed offline. Rock has to confirm roster changes.');
    expect(screen.getAllByText('Offline')[0]).toBeInTheDocument();
  });

  it('shows last saved names and a warning when the Rock roster is unavailable, with no editing', () => {
    setup({ plan: fixturePlan({ canEdit: true, roles: 'unavailable' }), roleOptions: ROLE_OPTIONS, onChangeRole: jest.fn() });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Rock roster unavailable');
    expect(roles).toHaveTextContent('The Rock roster could not be read. These names were last saved on the runsheet and may be out of date. Roles can be changed again when Rock responds.');
    expect(within(roles).queryByRole('button')).not.toBeInTheDocument();
    expect(roles).toHaveTextContent('Paolo Reyes');
  });

  it('explains names typed on the runsheet when roles are not linked', () => {
    setup({ plan: fixturePlan({ canEdit: false, roles: 'not-linked' }), campus: 'Brisbane' });
    const roles = within(side()).getByRole('region', { name: 'Key roles' });
    expect(roles).toHaveTextContent('Not linked to Rock');
    expect(roles).toHaveTextContent('Brisbane roles are not linked to the Rock roster yet.');
  });

  it('is a disclosure above the timeline below 1180, with aria-expanded', () => {
    setup();
    const disclosure = screen.getByRole('button', { name: /^Key roles/ });
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(disclosure).toHaveTextContent('Key roles8 of 10 filled');
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(disclosure.closest('.v3-ws-disc')).toHaveTextContent('Service Director');
  });
});

describe('preacher notes', () => {
  it('shows restricted notes to entitled people in the context column and as a disclosure', () => {
    setup();
    const notes = within(screen.getByRole('complementary', { name: 'Service context' })).getByRole('region', { name: 'Preacher notes' });
    expect(notes).toHaveTextContent('Preacher notes Restricted');
    const link = within(notes).getByRole('link', { name: 'Rooted-part-3-deep-water-notes.pdf' });
    expect(link).toHaveAttribute('href', '/api/runsheet-notes/file?channelId=2291&path=fixture%2Frooted-3.pdf&download=1');
    expect(screen.getByRole('button', { name: /^Preacher notes/ })).toHaveTextContent('1 file · Restricted');
  });

  it('leaves preacher notes out entirely for everyone else', () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    expect(screen.queryByText(/Preacher notes/)).not.toBeInTheDocument();
    expect(screen.queryByText('Restricted')).not.toBeInTheDocument();
  });
});

describe('header and states', () => {
  it('puts the service title in the one h1 and shows the save state', () => {
    setup({ savedAt: '9:46 AM' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service · 9:00 AM');
    expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('shows "Updated" to viewers', () => {
    setup({ plan: fixturePlan({ canEdit: false }), savedAt: '9:46 AM' });
    expect(screen.getByText('Updated 9:46 AM')).toBeInTheDocument();
  });

  it('shows the empty runsheet with Add activity for planners only', async () => {
    const { actions } = setup({ plan: fixturePlan({ canEdit: true, empty: true }) });
    expect(screen.getByText('This runsheet has no activities yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(actions!.addActivity).toHaveBeenCalledWith({ afterItemId: null, title: 'New activity', durationMinutes: 5 }));
    await waitFor(() => expect(titles()).toEqual(['New activity']));
  });

  it('tells viewers an empty runsheet has no flow yet, with no Add activity', () => {
    setup({ plan: fixturePlan({ canEdit: false, empty: true }) });
    expect(screen.getByText('The planner has not added the service flow yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  });
});
