/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { CompareTable } from '../CompareTable';
import type { CompareService, CompareSlot } from '../compareModel';
import { diffServiceApi, diffSourcePlan } from '../fixtures/compareDiff';
const svc = (channelId: number, time: string): CompareService => ({ channelId, title: 'MNL Sunday Service', time, day: 'today', campus: 'MNL' });
const NINE = svc(3301, '9:00 AM');
const OTHERS = [svc(3302, '11:00 AM'), svc(3303, '4:00 PM'), svc(3304, '6:30 PM')];

async function plans(): Promise<ServicePlan[]> {
  const api = diffServiceApi('');
  return Promise.all(
    OTHERS.map(async (s) => {
      const result = await api.loadPlan(s.channelId);
      if (!result.success) throw new Error('fixture');
      return result.plan;
    }),
  );
}

/** 9AM with 11AM, 4PM and 6:30PM toggled on: three other services, four columns. */
async function setup(editable = true, here: { channelId: number; activityId: number } | null = null) {
  const loaded = await plans();
  const slots: CompareSlot[] = [{ service: NINE, status: 'ready', plan: diffSourcePlan() }, ...OTHERS.map((service, i): CompareSlot => ({ service, status: 'ready', plan: loaded[i] }))];
  const onOpen = jest.fn();
  render(<CompareTable slots={slots} self={NINE} viewId="all" songTitle={() => ''} onOpen={onOpen} onRetry={() => undefined} editable={editable} here={here} />);
  return { onOpen, loaded };
}

/** The rows of one activity: its band, its time row and its field rows. */
function activityRows(title: string): HTMLTableRowElement[] {
  const band = [...document.querySelectorAll<HTMLTableRowElement>('tr.v3-cmp-band')].find((tr) => tr.querySelector('.v3-cmp-tt')?.textContent === title);
  if (!band) throw new Error('no activity ' + title);
  const rows = [band];
  for (let tr = band.nextElementSibling as HTMLTableRowElement | null; tr && !tr.classList.contains('v3-cmp-band'); tr = tr.nextElementSibling as HTMLTableRowElement | null) rows.push(tr);
  return rows;
}
const fieldRow = (title: string, label: string) => activityRows(title).find((tr) => tr.querySelector('th.v3-cmp-f')?.textContent === label)!;

describe('the line under compare says how to edit only to who may (runsheet 542)', () => {
  const EDIT = 'To edit an activity, tap its start time.';
  const READ_ONLY = 'Read only. To change something, open that service.';
  async function line(mine: boolean, theirs: boolean) {
    const [other] = await plans();
    const slots: CompareSlot[] = [
      { service: NINE, status: 'ready', plan: { ...diffSourcePlan(), canEdit: mine } },
      { service: OTHERS[0], status: 'ready', plan: { ...other, canEdit: theirs } },
      { service: OTHERS[1], status: 'loading' },
    ];
    render(<CompareTable slots={slots} self={NINE} viewId="all" songTitle={() => ''} onOpen={jest.fn()} onRetry={() => undefined} editable={mine} />);
    return document.querySelector('p.v3-cmp-end')?.textContent;
  }

  it.each([
    ['this service', true, false, EDIT],
    ['only the other one', false, true, EDIT],
    ['neither', false, false, READ_ONLY],
  ])('may edit %s', async (_name, mine, theirs, said) => {
    await expect(line(mine, theirs)).resolves.toBe(said);
  });
});

describe('CompareTable with three other services (Rico: more than two services a day)', () => {
  it('has one column per service, each heading its time with a quiet Edit icon that links to it (issue 330)', async () => {
    await setup();
    const table = screen.getByRole('table');
    expect(within(table.querySelector('thead')!).getAllByRole('columnheader')).toHaveLength(5);
    expect(document.querySelector<HTMLElement>('.v3-cmp-t')!.style.getPropertyValue('--n')).toBe('4');
    const heads = screen.getAllByRole('link', { name: /^Edit .+ service$/ });
    expect(heads.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Edit 9AM service', '/services/3301'],
      ['Edit 11AM service', '/services/3302'],
      ['Edit 4PM service', '/services/3303'],
      ['Edit 6:30PM service', '/services/3304'],
    ]);
    // The time is a plain heading beside the icon; the bordered "Open" box and the word are gone.
    const head = heads[2].closest('.v3-cmp-hn')!;
    expect(head.querySelector('.v3-cmp-time')).toHaveTextContent(/^4PM$/);
    expect(heads[2].closest('th')).not.toHaveTextContent(/\bOpen\b/);
    expect(document.querySelector('.v3-cmp-open')).toBeNull();
    // The pencil (Heroicons PencilSquare) and its tooltip, "Edit 4PM".
    expect(heads[2].querySelector('svg')).not.toBeNull();
    expect(heads[2].querySelector('.v3-cmp-tip')).toHaveTextContent('Edit 4PM');
    expect(heads[2].querySelector('.v3-cmp-tip')).toHaveAttribute('aria-hidden', 'true');
    // Only this service's own column says so.
    expect([...table.querySelectorAll('thead .v3-cmp-cur')].map((el) => el.closest('th')?.querySelector('.v3-cmp-time')?.textContent)).toEqual(['9AM']);
  });

  it('counts the differing activities once and keys the highlight to this service', async () => {
    await setup();
    const strip = document.querySelector('.v3-cmp-strip')!;
    expect(strip).toHaveTextContent('10 of 22 activities differ from 9AM');
    expect(strip).toHaveTextContent('Highlighted = different from 9AM');
  });

  it('highlights a value only in the column of the service that changed it', async () => {
    await setup();
    const band = fieldRow('Silent Night (A)', 'Band');
    expect([...band.querySelectorAll('td')].map((td) => td.classList.contains('v3-cmp-d'))).toEqual([false, false, true, false]);
    const people = fieldRow('MC1', 'People');
    expect([...people.querySelectorAll('td')].map((td) => td.classList.contains('v3-cmp-d'))).toEqual([false, true, false, false]);
    // A value the same in all four reads once, across the columns.
    const same = fieldRow('Runsheet Huddle', 'People').querySelector('td.v3-cmp-one');
    expect(same).toHaveAttribute('colspan', '4');
  });

  it('names a service that lacks an activity, and the only one that has it', async () => {
    await setup();
    expect(activityRows('Baptism Video')[0]).toHaveTextContent('Not in 11AM');
    const times = [...activityRows('Baptism Video')[1].querySelectorAll('td.v3-cmp-at')].map((td) => td.textContent);
    expect(times[1]).toBe('Not in 11AM');
    expect(activityRows('Child Dedication')[0]).toHaveTextContent('Only in 11AM');
    expect([...activityRows('Child Dedication')[1].querySelectorAll('td.v3-cmp-at')].map((td) => td.textContent)).toEqual([
      'Not in 9AM',
      expect.stringMatching(/^\d{1,2}:\d{2} [AP]M$/),
      'Not in 4PM',
      'Not in 6:30PM',
    ]);
  });

  it("links each service's start time to that activity in that service, and opens it in the app", async () => {
    const { onOpen, loaded } = await setup();
    const sermonIn4 = loaded[1].activities.find((a) => a.titleText === 'Sermon')!.id;
    const links = within(activityRows('Sermon')[1]).getAllByRole('link');
    expect(links).toHaveLength(4);
    const four = links[2];
    expect(four).toHaveAccessibleName(/^\d{1,2}:\d{2} [AP]M, open Sermon in 4PM$/);
    expect(four).toHaveAttribute('href', `/services/3303?activity=${sermonIn4}`);
    fireEvent.click(four);
    expect(onOpen).toHaveBeenCalledWith(3303, sermonIn4, { control: `at:3303:${sermonIn4}`, title: 'Sermon' });
    // A modified click is the browser's: a new tab, not an in-app move.
    onOpen.mockClear();
    fireEvent.click(four, { metaKey: true });
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }), { ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    expect(onOpen).toHaveBeenCalledWith(3303, undefined, { control: 'edit:3303' });
  });

  it('gives view-only people the open-in icon, never a pencil (issue 330)', async () => {
    await setup(false);
    const open = screen.getByRole('link', { name: 'Open 4PM service' });
    expect(open).toHaveAttribute('href', '/services/3303');
    expect(open.querySelector('.v3-cmp-tip')).toHaveTextContent('Open 4PM');
    expect(screen.queryByRole('link', { name: /^Edit / })).not.toBeInTheDocument();
    // The two icons are different glyphs: the viewer's is Heroicons ArrowTopRightOnSquare.
    const { container } = render(<ArrowTopRightOnSquareIcon />);
    expect(open.querySelector('svg path')?.getAttribute('d')).toBe(container.querySelector('path')?.getAttribute('d'));
  });

  it('marks the band compare was left from: "You were here" (issue 330)', async () => {
    const { loaded } = await setup();
    const sermonIn4 = loaded[1].activities.find((a) => a.titleText === 'Sermon')!.id;
    cleanup();
    await setup(true, { channelId: 3303, activityId: sermonIn4 });
    const marked = document.querySelectorAll('tr.v3-cmp-band[data-here]');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent(/^Sermon\s*You were here/);
  });

  it('heads a service whose name has no time with its plan\'s start clock, so 4PM and 10AM can be told apart (#303)', async () => {
    const loaded = await plans();
    const bare = (channelId: number): CompareService => ({ channelId, title: 'MNL Crowne', time: '', day: 'today', campus: 'MNL' });
    const at = (start: string): ServicePlan => ({ ...loaded[0], serviceStart: start });
    const slots: CompareSlot[] = [
      { service: bare(1), status: 'ready', plan: at('10:00:00 AM') },
      { service: bare(2), status: 'ready', plan: at('4:00:00 PM') },
    ];
    render(<CompareTable slots={slots} self={bare(1)} viewId="all" songTitle={() => ''} onOpen={jest.fn()} onRetry={() => undefined} />);
    expect([...document.querySelectorAll('thead .v3-cmp-time')].map((el) => el.textContent)).toEqual(['10AM', '4PM']);
  });

  it('keeps the table on a phone: no cell carries its own service label', async () => {
    await setup();
    expect(document.querySelector('.v3-cmp-tb [data-svc]')).toBeNull();
    const detail = [...fieldRow('Silent Night (A)', 'Band').querySelectorAll('td')];
    expect(detail.map((td) => td.textContent)).toEqual(['Keys and vocals only.', 'Keys and vocals only.', expect.stringContaining('cello'), 'Keys and vocals only.']);
  });

  it('wraps what spans the columns, so a phone can keep it in view', async () => {
    await setup();
    expect(fieldRow('Runsheet Huddle', 'People').querySelector('td.v3-cmp-one > .v3-cmp-wide')).toHaveTextContent('Mara Santos');
    expect(document.querySelector('td.v3-cmp-pairnote > .v3-cmp-wide')).toHaveTextContent('Paired by its place in the order.');
  });

  it('repeats the service names for a phone, hidden from screen readers and with nothing to focus', async () => {
    await setup();
    const pin = document.querySelector<HTMLElement>('.v3-cmp-pin')!;
    expect(pin).toHaveAttribute('aria-hidden', 'true');
    expect([...pin.querySelectorAll('.v3-cmp-time')].map((el) => el.textContent)).toEqual(['9AM', '11AM', '4PM', '6:30PM']);
    expect(pin.querySelector('a, button, input, select, textarea, [tabindex]')).toBeNull();
    // Outside the sideways scroll box, which would keep it from following the page.
    expect(pin.closest('.v3-cmp-xs')).toBeNull();
  });

  it('shows the repeated names under the header once the headings have passed it, and follows a sideways scroll', async () => {
    let headerHeight = 128;
    const heights = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('v3-ws-top')) return headerHeight;
      return this.classList.contains('v3-cmp-pin-t') ? 40 : 0;
    });
    render(
      <div className="v3-ws">
        <header className="v3-ws-top" />
        <CompareTable slots={[{ service: NINE, status: 'ready', plan: diffSourcePlan() }]} self={NINE} viewId="all" songTitle={() => ''} onOpen={jest.fn()} onRetry={() => undefined} />
      </div>,
    );
    const pin = document.querySelector<HTMLElement>('.v3-cmp-pin')!;
    const thead = document.querySelector('thead')!;
    const box = document.querySelector<HTMLElement>('.v3-cmp-xs')!;
    // Placed on mount, before any scroll.
    expect(pin.style.top).toBe('128px');
    const headingsEndAt = (bottom: number) => {
      jest.spyOn(thead, 'getBoundingClientRect').mockReturnValue({ bottom } as DOMRect);
      fireEvent.scroll(window);
    };
    headingsEndAt(169);
    expect(pin).not.toHaveAttribute('data-on');
    // Header 128 plus the row's own 40.
    headingsEndAt(168);
    expect(pin).toHaveAttribute('data-on');
    headingsEndAt(400);
    expect(pin).not.toHaveAttribute('data-on');
    headerHeight = 61;
    fireEvent.resize(window);
    expect(pin.style.top).toBe('61px');

    Object.defineProperty(box, 'scrollLeft', { configurable: true, value: 107 });
    fireEvent.scroll(box);
    expect(document.querySelector<HTMLElement>('.v3-cmp-pin-t')!.style.transform).toBe('translateX(-107px)');
    heights.mockRestore();
  });
});

describe('a control focused in a column out of sight (Back to compare)', () => {
  /** A 390px box scrolled to `scrollLeft`, over four 120px columns. Returns the box. */
  async function phoneTable(scrollLeft: number, phone = true) {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({ matches: phone && query === '(max-width: 599px)' })) as typeof window.matchMedia;
    await setup();
    const box = document.querySelector<HTMLElement>('.v3-cmp-xs')!;
    Object.defineProperty(box, 'scrollLeft', { configurable: true, writable: true, value: scrollLeft });
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      // Inset from the window's edge, so the math has to use the box's own sides.
      if (this === box) return { left: 10, right: 400 } as DOMRect;
      const cell = this as HTMLTableCellElement;
      const column = cell.tagName === 'TH' ? cell.cellIndex - 1 : [...cell.parentElement!.querySelectorAll('td.v3-cmp-at')].indexOf(cell);
      const left = 10 + column * 120 - box.scrollLeft;
      return { left, right: left + 120 } as DOMRect;
    });
    return box;
  }
  const timeIn = (name: string) => screen.getAllByRole('link', { name: new RegExp(`, open Sermon in ${name}$`) })[0];
  const pencil = (name: string) => screen.getByRole('link', { name: `Edit ${name} service` });
  afterEach(() => {
    jest.restoreAllMocks();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('brings the column of a time, or of a heading pencil, into view from the right', async () => {
    const box = await phoneTable(0);
    timeIn('6:30PM').focus({ preventScroll: true });
    expect(box.scrollLeft).toBe(90);
    box.scrollLeft = 0;
    pencil('6:30PM').focus({ preventScroll: true });
    expect(box.scrollLeft).toBe(90);
  });

  it('brings a column back from the left, and leaves one already in view where it is', async () => {
    const box = await phoneTable(90);
    timeIn('4PM').focus();
    expect(box.scrollLeft).toBe(90);
    timeIn('9AM').focus();
    expect(box.scrollLeft).toBe(0);
  });

  it('never slides the table under a press, so the click still lands', async () => {
    const box = await phoneTable(0);
    const link = timeIn('6:30PM');
    fireEvent.pointerDown(link);
    link.focus();
    expect(box.scrollLeft).toBe(0);
    // Once that press is over, focus moved by the page is followed again.
    fireEvent.click(link, { metaKey: true });
    link.blur();
    link.focus();
    expect(box.scrollLeft).toBe(90);
  });

  it.each([
    ['a swipe that the browser took over', (box: HTMLElement) => fireEvent.pointerCancel(box)],
    ['a key', (box: HTMLElement) => fireEvent.keyDown(box, { key: 'Tab' })],
  ])('follows focus again after %s ends a press with no click', async (_by, end) => {
    const box = await phoneTable(0);
    fireEvent.pointerDown(box);
    end(box);
    timeIn('6:30PM').focus();
    expect(box.scrollLeft).toBe(90);
  });

  it('stays where the reader scrolled it when the window gets focus back', async () => {
    const box = await phoneTable(0);
    const link = timeIn('6:30PM');
    link.focus();
    box.scrollLeft = 0;
    // Another tab or app: the control loses and regains focus while it stays the active element.
    fireEvent.focusOut(link);
    fireEvent.focusIn(link);
    expect(box.scrollLeft).toBe(0);
    // Leaving the control itself and coming back to it is followed as before.
    link.blur();
    link.focus();
    expect(box.scrollLeft).toBe(90);
  });

  it('leaves the table alone from 600 up', async () => {
    const box = await phoneTable(0, false);
    timeIn('6:30PM').focus();
    expect(box.scrollLeft).toBe(0);
  });
});

describe('compare on a phone (actions.css)', () => {
  const css = readFileSync(join(__dirname, '../actions.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** The last under-600 block, brace for brace, and everything outside it. */
  const at = css.lastIndexOf('@media (max-width: 599px)');
  let end = css.indexOf('{', at);
  for (let depth = 0; end < css.length; end++) {
    if (css[end] === '{') depth++;
    else if (css[end] === '}' && --depth === 0) break;
  }
  const phone = css.slice(at, end + 1);
  const rest = css.slice(0, at) + css.slice(end + 1);
  const rule = (scope: string, selector: string) => {
    const match = new RegExp(`(?:^|[},{])\\s*${selector.replace(/[.[\]()*+?]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(scope);
    if (!match) throw new Error('no rule ' + selector);
    return match[1];
  };
  const columns = 'grid-template-columns: repeat(var(--n), minmax(0, 1fr));';
  const width = 'width: max(100%, calc(var(--n) * var(--cmp-col-min)));';

  it('gives each service one equal column, the field label on a row of its own, and no label before a value', () => {
    expect(css).not.toContain('data-svc');
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-tb tr')).toContain(columns);
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin-t')).toContain(columns);
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-tb')).toContain(width);
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin-t')).toContain(width);
    const spanning = /([^{}]*)\{\s*grid-column: 1 \/ -1;/.exec(phone)?.[1] ?? '';
    for (const part of ['tr.v3-cmp-band th', 'tr.v3-cmp-fr th', 'td.v3-cmp-one', 'td.v3-cmp-len', 'td.v3-cmp-pairnote']) expect(spanning).toContain(part);
  });

  it('leaves the table as it was from 600 up', () => {
    expect(rest).not.toContain('repeat(var(--n)');
    expect(rest).not.toMatch(/\.v3-cmp-tb colgroup/);
  });

  it('keeps the band compare was left from, and what spans the columns, in view while the table scrolls sideways', () => {
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-tb tr.v3-cmp-band[data-here] div')).toContain('position: sticky;');
    const wide = rule(phone, '.v3 .v3-cmp-t .v3-cmp-wide');
    for (const declaration of ['display: block;', 'position: sticky;', 'left: var(--s2);']) expect(wide).toContain(declaration);
  });

  it('puts an activity\'s rows on the row ground, and keeps section headings, column headings and the repeated names on theirs', () => {
    const table = '.v3 .v3-cmp-t .v3-cmp-tb ';
    expect(rule(rest, table + 'tr.v3-cmp-band th')).toContain('background: var(--cmp-row-bg);');
    expect(rule(rest, table + 'tr.v3-cmp-when td')).toContain('background: var(--cmp-row-bg);');
    expect(rule(phone, table + 'tbody tr.v3-cmp-when')).toContain('background: var(--cmp-row-bg);');
    expect(rule(rest, table + 'tr.v3-cmp-band.v3-cmp-sec th')).toContain('background: var(--sunk);');
    expect(rule(rest, table + 'tr.v3-cmp-secat td')).toContain('background: var(--sunk);');
    expect(rule(rest, table + 'thead th')).toContain('background: var(--bg);');
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin-r')).toContain('background: var(--bg);');
  });

  it('shows the repeated names on phones only, and only once the headings have gone', () => {
    expect(rule(rest, '.v3 .v3-cmp-pin')).toContain('display: none;');
    expect(rule(rest, '.v3 .v3-cmp-wide')).toContain('display: contents;');
    const pin = rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin');
    for (const declaration of ['position: sticky;', 'height: 0;', 'visibility: hidden;']) expect(pin).toContain(declaration);
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin[data-on]')).toContain('visibility: visible;');
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin-r')).toContain('overflow: hidden;');
  });
});

// Read when a test runs, so this file still loads where that fixture module does not exist.
const sectionsComparePlan = (channelId: number): ServicePlan =>
  jest.requireActual<typeof import('@/v3/sections/compare/data')>('@/v3/sections/compare/data').sectionsComparePlan(channelId);

describe('section headings in the compare table (issue 255)', () => {
  const nine = () => sectionsComparePlan(2291);
  const eleven = () => sectionsComparePlan(2292);
  const table = (first: ServicePlan, second: ServicePlan) => {
    const slots: CompareSlot[] = [
      { service: NINE, status: 'ready', plan: first },
      { service: OTHERS[0], status: 'ready', plan: second },
    ];
    render(<CompareTable slots={slots} self={NINE} viewId="all" songTitle={() => ''} onOpen={() => undefined} onRetry={() => undefined} />);
  };
  const setTimes = (title: string) => activityRows(title).find((tr) => tr.classList.contains('v3-cmp-secat'));
  const texts = (tr: HTMLTableRowElement) => [...tr.cells].map((cell) => cell.textContent);
  const strip = () => document.querySelector('.v3-cmp-strip')!;

  it('draws each heading as a band across every column, with no length and no start times', () => {
    table(nine(), eleven());
    const bands = [...document.querySelectorAll<HTMLTableRowElement>('tr.v3-cmp-sec')];
    expect(bands.map((tr) => tr.querySelector('.v3-cmp-tt')?.textContent)).toEqual(['Pre-service', 'Fast Songs', 'Welcome', 'Slow Songs', 'Message']);
    for (const band of bands) {
      expect(band).toHaveClass('v3-cmp-band');
      expect(band.cells).toHaveLength(1);
      expect(band.cells[0].colSpan).toBe(3);
      for (const tr of activityRows(band.querySelector('.v3-cmp-tt')!.textContent!)) {
        expect(tr.querySelector('a.v3-cmp-at-a')).toBeNull();
        expect(tr).not.toHaveTextContent('Length');
      }
    }
  });

  it('puts each service\'s set time under the band, marking only the one that differs, and no row without one', () => {
    table(nine(), eleven());
    expect(setTimes('Pre-service')).toBeUndefined();
    expect(texts(setTimes('Fast Songs')!)).toEqual(['', 'Ends 9:15 AM', 'Ends 11:15 AM']);
    expect(setTimes('Fast Songs')!.querySelector('ins')).toBeNull();
    expect(texts(setTimes('Slow Songs')!)).toEqual(['', '20 min', 'Differs: 25 min']);
    expect(setTimes('Slow Songs')!.querySelector('ins.v3-cmp-n')).toHaveTextContent('25 min');
    expect(activityRows('Slow Songs')[0]).toHaveTextContent('Differs');
    expect(activityRows('Fast Songs')[0]).not.toHaveTextContent('Differs');
  });

  it('says "No set time" beside a service that has one', () => {
    const second = eleven();
    table(nine(), { ...second, activities: second.activities.map((a) => (a.titleText === 'Slow Songs' ? { ...a, section: { kind: 'none' as const } } : a)) });
    expect(texts(setTimes('Slow Songs')!)).toEqual(['', '20 min', 'Differs: No set time']);
  });

  it('says where a moved heading with no set time now runs', () => {
    const plan = diffSourcePlan();
    const [first, next] = plan.activities;
    const heading = { ...first, id: 1, title: 'Part two', titleText: 'Part two', durationMinutes: 0, detail: '', people: [], teamNotes: [], section: { kind: 'none' as const } };
    table({ ...plan, activities: [heading, first, next] }, { ...plan, activities: [first, heading, next] });
    expect(activityRows('Part two')[0]).toHaveTextContent('Moved');
    expect(texts(setTimes('Part two')!)).toEqual(['', '', 'Runs before ' + next.titleText]);
  });

  it('counts activities only in the strip', () => {
    table(nine(), eleven());
    expect(strip()).toHaveTextContent('3 of 15 activities differ from 9AM');
  });

  it('does not say "No differences" when only a set time differs', () => {
    const first = nine();
    table(first, { ...first, activities: first.activities.map((a) => (a.titleText === 'Slow Songs' ? { ...a, section: { kind: 'length' as const, minutes: 25 } } : a)) });
    expect(strip()).toHaveTextContent('No activities differ. Section headings do.');
    expect(strip()).not.toHaveTextContent('No differences');
    expect(strip()).toHaveTextContent('Highlighted = different in 11AM');
  });

  it('keeps the "Paired by its place" note green under a heading, and not under an activity', () => {
    const second = eleven();
    const renamed: Record<string, string> = { 'Slow Songs': 'Slow Worship', 'Runsheet Huddle': 'Runsheet Briefing' };
    table(nine(), { ...second, activities: second.activities.map((a) => (renamed[a.titleText] ? { ...a, title: renamed[a.titleText], titleText: renamed[a.titleText] } : a)) });
    const note = (title: string) => activityRows(title).find((tr) => tr.textContent?.startsWith('Paired by its place'));
    expect(note('Slow Songs')).toHaveClass('v3-cmp-secnote');
    expect(note('Runsheet Huddle')).toHaveClass('v3-cmp-when');
    expect(note('Runsheet Huddle')).not.toHaveClass('v3-cmp-secnote');
  });

  it('says a heading a service does not have is not in it', () => {
    const second = eleven();
    table(nine(), { ...second, activities: second.activities.filter((a) => a.titleText !== 'Slow Songs') });
    expect(activityRows('Slow Songs')[0]).toHaveTextContent('Only in 9AM');
    expect(texts(setTimes('Slow Songs')!)).toEqual(['', '20 min', 'Not in 11AM']);
  });

  it('leaves a table with no sections with the markup it had', () => {
    table(diffSourcePlan(), diffSourcePlan());
    expect(document.querySelector('.v3-cmp-sec, .v3-cmp-secat')).toBeNull();
    for (const band of document.querySelectorAll('tr.v3-cmp-band')) {
      expect(band.className).toBe('v3-cmp-band');
      expect(band.nextElementSibling).toHaveClass('v3-cmp-when');
    }
    expect(strip()).toHaveTextContent('No differences. These 2 services match.');
  });
});
