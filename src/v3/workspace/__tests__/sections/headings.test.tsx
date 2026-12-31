/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { sectionPlan, SECTION_ROW, type SectionScene } from '@/v3/sections/fixtures/rows';
import { fixtureActions } from '../../fixtures/data';
import { retime } from '../../model';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../../ServiceWorkspace';

/* Runsheet 255: section headings, the planned end and the live state in the Timeline. Made-up rows. */

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila', campus: 'Manila' };
const START = 8 * 60;
const at = (hours: number, minutes: number) => hours * 60 + minutes;

/** Each heading with its own set time object, as a plan read from Rock has them. */
const plan = (scene: SectionScene = 'sections', canEdit = true): ServicePlan => JSON.parse(JSON.stringify(sectionPlan(scene, { canEdit, startMinutes: START })));

/** A running service at this Manila clock, seen with editing on. */
const running = (minutes: number) =>
  ({
    phase: 'running',
    readFirst: false,
    clock: { dateKey: '2026-12-13', minutes },
    schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' },
    setEditing: () => undefined,
  }) as unknown as ServiceWorkspaceProps['live'];

function mount(props: Partial<ServiceWorkspaceProps> & { plan?: ServicePlan } = {}) {
  const shown = props.plan ?? plan();
  const actions = shown.canEdit ? fixtureActions(shown) : undefined;
  const moveActivity = actions && jest.spyOn(actions, 'moveActivity');
  render(<ServiceWorkspace {...HEADING} offline={false} actions={actions} {...props} plan={shown} />);
  return { plan: shown, moveActivity };
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const items = () => Array.from(flow().querySelectorAll<HTMLElement>(':scope > li'));
/** The list as read: each row's title, "Earlier" for the folded band and "now" for the time line. */
const listed = () =>
  items().map((li) => (li.classList.contains('v3-ws-earlier') ? 'Earlier' : li.classList.contains('v3-ws-now') ? 'now' : li.querySelector('.v3-act-title')!.textContent));
const row = (title: string) => items().find((li) => li.querySelector('.v3-act-title')?.textContent === title)!;
const header = (title: string) => row(title).querySelector<HTMLElement>('.v3-act-h')!;
const setTime = (title: string) => row(title).querySelector('.v3-sec-t')!.textContent;
const start = (title: string) => row(title).querySelector('.v3-act-start')!.textContent;
const earlier = () => flow().querySelector('.v3-ws-earlier button span')!.textContent;

/** The rows with one activity's length changed, retimed as the plan model does. */
function lengthened(base: ServicePlan, id: number, minutes: number): ServicePlan {
  const activities = base.activities.map((a) => (a.id === id ? { ...a, durationMinutes: minutes } : a));
  return { ...base, activities: retime(activities, base.serviceStartMinutes) };
}

beforeEach(() => {
  // A running service scrolls to its time line on open; jsdom has no scrolling.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('the heading row', () => {
  it('is a level 3 heading with no start time or length, and the set time at its right', () => {
    mount();
    const fast = header('Fast Songs');
    expect(row('Fast Songs')).toHaveClass('v3-sec');
    expect(row('Fast Songs').querySelector('.v3-act-time')).toBeNull();
    expect(row('Fast Songs').querySelector('.v3-act-notes')).toBeNull();
    expect(within(row('Fast Songs')).getByRole('heading', { level: 3 })).toContainElement(fast);
    expect(fast.tagName).toBe('BUTTON');
    expect(setTime('Fast Songs')).toBe('Ends 9:15 AM');
    expect(setTime('Slow Songs')).toBe('20 min');
    expect(setTime('Message')).toBe('');
    // An activity row is as it was.
    expect(row('Angels Medley')).not.toHaveClass('v3-sec');
    expect(start('Angels Medley')).toBe('9:00 AM');
    expect(within(row('Angels Medley')).queryByRole('heading')).toBeNull();
  });

  it('opens like an activity, without the line about having no details', () => {
    mount();
    fireEvent.click(header('Message'));
    expect(header('Message')).toHaveAttribute('aria-expanded', 'true');
    expect(within(row('Message')).getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    expect(within(row('Message')).queryByText('No details for this activity yet.')).toBeNull();
  });

  it('is plain text for a viewer when it has nothing to open, and a button when it does', () => {
    mount({ plan: plan('sections', false) });
    expect(within(row('Message')).queryByRole('button')).toBeNull();
    expect(header('Message').tagName).toBe('SPAN');
    expect(row('Message').querySelector('.v3-chev')).toBeNull();
    expect(within(row('Message')).getByRole('heading', { level: 3 })).toHaveTextContent('Message');
    // Fast Songs keeps its people and notes.
    fireEvent.click(header('Fast Songs'));
    expect(header('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    expect(within(row('Fast Songs')).getByText('Team notes')).toBeInTheDocument();
  });

  it.each([
    ['a person', (a: PlanActivity) => ({ ...a, people: a.people.map((cell, i) => (i === 0 ? { ...cell, names: ['Ana Lopez'] } : cell)) })],
    ['detail', (a: PlanActivity) => ({ ...a, detail: '<p>Lights up.</p>' })],
    ['a team note', (a: PlanActivity) => ({ ...a, teamNotes: a.teamNotes.map((note, i) => (i === 0 ? { ...note, value: 'Click track' } : note)) })],
  ])('opens for a viewer when it has %s', (_what, fill) => {
    const base = plan('sections', false);
    mount({ plan: { ...base, activities: base.activities.map((a) => (a.id === SECTION_ROW.message ? fill(a) : a)) } });
    expect(header('Message').tagName).toBe('BUTTON');
  });

  it('keeps a button for a planner who finished editing, with a line instead of an empty panel', () => {
    mount({ live: { ...running(at(7, 15))!, readFirst: true } });
    fireEvent.click(header('Message'));
    expect(header('Message').tagName).toBe('BUTTON');
    expect(within(row('Message')).getByText('No details for this activity yet.')).toBeInTheDocument();
  });

  it('opens for a viewer when it has only a song', () => {
    mount({ plan: plan('sections', false), songs: { [SECTION_ROW.message]: [{ id: 1, title: 'Steadfast' }] } });
    expect(header('Message').tagName).toBe('BUTTON');
  });

  it('stays shut for a viewer when it has nothing to open, though it was open before', () => {
    mount({ plan: plan('sections', false), initial: { expanded: [SECTION_ROW.message] } });
    expect(row('Message')).toHaveAttribute('data-open', 'false');
    expect(row('Message').querySelector('.v3-act-b')).toBeNull();
  });

  it('names the teams with a note on the wide row in All, and nothing when there is none', () => {
    mount();
    expect(row('Fast Songs').querySelector('.v3-act-wsub')).toHaveTextContent(/^Notes for .*Band/);
    expect(row('Message').querySelector('.v3-act-wsub')).toBeNull();
  });

  it.each([
    ['over', '3 min over'],
    ['free', '2 min free'],
  ] as const)('shows editors how far songs that run %s are off the set time, and viewers the set time alone', (scene, off) => {
    mount({ plan: plan(scene) });
    expect(setTime('Fast Songs')).toBe(`Ends 9:15 AM · ${off}`);
    expect(row('Fast Songs').querySelector('.v3-sec-off')).toHaveTextContent(off);
  });

  it.each(['over', 'free'] as const)('gives a viewer the set time alone when the songs run %s', (scene) => {
    mount({ plan: plan(scene, false) });
    expect(setTime('Fast Songs')).toBe('Ends 9:15 AM');
    expect(flow().querySelector('.v3-sec-off')).toBeNull();
  });

  it('keeps later cues when an earlier edit pushes a section past its set end', () => {
    // Pre-roll Starts runs 20 minutes longer: Fast Songs starts after it was set to end.
    const before = plan();
    mount({ plan: lengthened(before, before.activities.find((a) => a.titleText === 'Pre-roll Starts')!.id, 24) });
    expect(setTime('Fast Songs')).toBe('Ends 9:15 AM · 20 min over');
    expect(start('Angels Medley')).toBe('9:20 AM');
    expect(start('MC1')).toBe('9:15 AM');
  });

  it('reads the team note under it in that team\'s view, and keeps its weight', () => {
    mount({ initial: { view: 'band' } });
    expect(row('Fast Songs')).not.toHaveClass('v3-act-quiet');
    expect(row('Fast Songs').querySelector('.v3-act-wsub')).toHaveTextContent(/^Band: /);
    expect(row('Message')).not.toHaveClass('v3-act-quiet');
  });

  it('shows no old start time when it is moved while reordering', () => {
    mount({ initial: { reorder: { selected: SECTION_ROW.fastSongs } } });
    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
    expect(listed().indexOf('Fast Songs')).toBeLessThan(listed().indexOf('Pre-roll Starts'));
    expect(row('Fast Songs')).not.toHaveTextContent('Was ');
    expect(row('Fast Songs')).not.toHaveClass('v3-act-changed');
    expect(row('Pre-roll Starts')).not.toHaveTextContent('Was ');
  });
});

describe('the planned end', () => {
  it('is the last section\'s set end, not where its rows stop', () => {
    const base = plan();
    const like = base.activities.find((a) => a.titleText === 'MC1')!;
    const activities = retime(
      [
        { ...like, id: 1, titleText: 'Closing', title: 'Closing', durationMinutes: 0, section: { kind: 'end' as const, minutes: 30 } },
        { ...like, id: 2, durationMinutes: 60 },
      ],
      START,
    );
    mount({ plan: { ...base, activities } });
    expect(screen.getByText('Planned end 8:30 AM')).toBeInTheDocument();
    expect(setTime('Closing')).toBe('Ends 8:30 AM · 30 min over');
  });
});

describe('while live', () => {
  it('moves the mark to the next activity at its planned start, though the songs still overlap it', () => {
    mount({ plan: plan('over'), live: running(at(9, 14)) });
    expect(listed().slice(listed().indexOf('now'), listed().indexOf('now') + 2)).toEqual(['now', 'The Joy']);
    expect(earlier()).toBe('Earlier · 6 activities, 8:00 AM to 9:08 AM');
  });

  it('has left the overrunning song at the next activity\'s start', () => {
    mount({ plan: plan('over'), live: running(at(9, 15)) });
    const list = listed();
    expect(list.slice(list.indexOf('The Joy') + 1, list.indexOf('The Joy') + 4)).toEqual(['now', 'Welcome', 'MC1']);
    expect(row('The Joy')).toHaveClass('v3-act-past');
    expect(row('MC1')).not.toHaveClass('v3-act-past');
    expect(row('Welcome')).not.toHaveClass('v3-act-past');
    expect(earlier()).toBe('Earlier · 7 activities, 8:00 AM to 9:15 AM');
  });

  it('keeps the running section\'s heading above the first activity shown while Earlier is hidden', () => {
    mount({ plan: plan('over'), live: running(at(9, 10)), initial: { hideEarlier: true } });
    expect(listed().slice(0, 4)).toEqual(['Earlier', 'Fast Songs', 'now', 'The Joy']);
    expect(row('Fast Songs')).not.toHaveClass('v3-act-past');
    expect(earlier()).toBe('Earlier · 6 activities, 8:00 AM to 9:08 AM');
    // Shown again, the heading is where it belongs, once.
    fireEvent.click(screen.getByRole('button', { name: /^Earlier/ }));
    expect(listed().filter((title) => title === 'Fast Songs')).toHaveLength(1);
    expect(listed().indexOf('Fast Songs')).toBe(listed().indexOf('Angels Medley') - 1);
  });

  it('adds no second heading when the first row shown is one', () => {
    mount({ plan: plan('over'), live: running(at(9, 15)), initial: { hideEarlier: true } });
    expect(listed().slice(0, 4)).toEqual(['Earlier', 'now', 'Welcome', 'MC1']);
  });

  it('keeps the heading above the time line in the free time of a last section', () => {
    const base = plan();
    const like = base.activities.find((a) => a.titleText === 'MC1')!;
    const activities = retime(
      [
        { ...like, id: 1, titleText: 'Closing', title: 'Closing', durationMinutes: 0, section: { kind: 'end' as const, minutes: 30 } },
        { ...like, id: 2, durationMinutes: 10 },
      ],
      START,
    );
    mount({ plan: { ...base, activities }, live: running(at(8, 20)), initial: { hideEarlier: true } });
    expect(listed()).toEqual(['Earlier', 'Closing', 'now']);
  });

  it('keeps headings and cut-off rows right on a Global viewer\'s clock', () => {
    mount({
      plan: plan('over'),
      live: running(at(9, 15)),
      globalTime: { shiftMinutes: 120, campusName: 'Sydney' } as ServiceWorkspaceProps['globalTime'],
      initial: { hideEarlier: true },
    });
    // Headings are not counted, and The Joy ends where the next section cut it off.
    expect(earlier()).toBe('Earlier · 7 activities, 10:00 AM to 11:15 AM');
    expect(start('MC1')).toBe('11:15 AM');
    fireEvent.click(screen.getByRole('button', { name: /^Earlier/ }));
    expect(setTime('Fast Songs')).toBe('Ends 11:15 AM · 3 min over');
  });
});

describe('acting from the pinned heading', () => {
  const mountPinned = () => mount({ plan: plan('over'), live: running(at(9, 10)), initial: { hideEarlier: true } });
  const fromMenu = (item: string) => {
    fireEvent.click(header('Fast Songs'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Fast Songs' }));
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  };
  const shown = () => expect(listed()).toContain('Angels Medley');

  it.each(['Move down', 'Add above', 'Duplicate', 'Reorder activities'])('shows the folded rows for %s from its menu', (item) => {
    mountPinned();
    expect(listed()).not.toContain('Angels Medley');
    fromMenu(item);
    shown();
  });

  it('shows the folded rows for Add below', () => {
    mountPinned();
    fireEvent.click(header('Fast Songs'));
    fireEvent.click(within(row('Fast Songs')).getByRole('button', { name: 'Add below' }));
    shown();
  });

  it('shows the folded rows when it is selected while reordering', () => {
    mountPinned();
    fireEvent.click(header('MC1'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reorder activities' }));
    expect(listed()).not.toContain('Angels Medley');
    fireEvent.click(header('Fast Songs'));
    shown();
    expect(header('Fast Songs')).toHaveAttribute('aria-pressed', 'true');
  });

  it('leaves Earlier hidden for an action on any other row', () => {
    mountPinned();
    fireEvent.click(header('MC1'));
    fireEvent.click(within(row('MC1')).getByRole('button', { name: 'Add below' }));
    expect(listed()).not.toContain('Angels Medley');
  });
});

describe('dragging with Earlier hidden', () => {
  const ROW = 60;
  /** jsdom lays nothing out: each activity row is 60 high, in the list's order. */
  function layOut() {
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(ROW);
    jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return Array.from(flow().querySelectorAll(':scope > li[data-flip^="a"]')).indexOf(this) * ROW;
    });
  }
  function pointer(type: string, target: Element | Document, clientY: number) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY, button: 0 });
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
    act(() => {
      target.dispatchEvent(event);
    });
  }

  it('drops a row where it is let go, past the folded rows under the pinned heading', async () => {
    jest.useFakeTimers();
    layOut();
    const { moveActivity } = mount({ plan: plan('over'), live: running(at(9, 10)), initial: { hideEarlier: true } });
    // Rows on screen: Fast Songs (pinned), The Joy, Welcome, MC1. Carry MC1 up over Welcome.
    const grabbed = 3 * ROW + ROW / 2;
    pointer('pointerdown', header('MC1'), grabbed);
    act(() => {
      jest.advanceTimersByTime(460);
    });
    pointer('pointermove', document, grabbed - ROW - 5);
    // The preview while it is held: above Welcome, and still after The Joy.
    expect(start('MC1')).toBe('9:18 AM');
    pointer('pointerup', document, grabbed - ROW - 5);
    expect(listed().slice(0, 5)).toEqual(['Earlier', 'Fast Songs', 'now', 'The Joy', 'MC1']);
    jest.useRealTimers();
    // Runsheet 542: the drop is a change of the draft, waiting for Save.
    expect(moveActivity).not.toHaveBeenCalled();
    expect(within(document.querySelector<HTMLElement>('.v3-wsbar')!).getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
