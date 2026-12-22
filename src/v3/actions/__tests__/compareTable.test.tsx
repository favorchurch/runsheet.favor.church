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
    render(
      <div className="v3-ws">
        <header className="v3-ws-top" />
        <CompareTable slots={[{ service: NINE, status: 'ready', plan: diffSourcePlan() }]} self={NINE} viewId="all" songTitle={() => ''} onOpen={jest.fn()} onRetry={() => undefined} />
      </div>,
    );
    const header = document.querySelector<HTMLElement>('.v3-ws-top')!;
    const pin = document.querySelector<HTMLElement>('.v3-cmp-pin')!;
    const thead = document.querySelector('thead')!;
    const box = document.querySelector<HTMLElement>('.v3-cmp-xs')!;
    Object.defineProperty(header, 'offsetHeight', { configurable: true, value: 128 });
    const headingsEndAt = (bottom: number) => {
      jest.spyOn(thead, 'getBoundingClientRect').mockReturnValue({ bottom } as DOMRect);
      fireEvent.scroll(window);
    };
    headingsEndAt(400);
    expect(pin).not.toHaveAttribute('data-on');
    expect(pin.style.top).toBe('128px');
    headingsEndAt(90);
    expect(pin).toHaveAttribute('data-on');
    headingsEndAt(400);
    expect(pin).not.toHaveAttribute('data-on');

    Object.defineProperty(box, 'scrollLeft', { configurable: true, value: 107 });
    fireEvent.scroll(box);
    expect(document.querySelector<HTMLElement>('.v3-cmp-pin-t')!.style.transform).toBe('translateX(-107px)');
  });
});

describe('compare on a phone (actions.css)', () => {
  const css = readFileSync(join(__dirname, '../actions.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const phoneAt = css.lastIndexOf('@media (max-width: 599px)');
  const phone = css.slice(phoneAt);
  const rule = (scope: string, selector: string) => {
    const match = new RegExp(`(?:^|[},{])\\s*${selector.replace(/[.[\]()*+?]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(scope);
    if (!match) throw new Error('no rule ' + selector);
    return match[1];
  };

  it('gives each service one equal column, the field label on a row of its own, and no label before a value', () => {
    expect(css).not.toContain('data-svc');
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-tb tr')).toContain('grid-template-columns: repeat(var(--n), minmax(0, 1fr));');
    expect(phone).toMatch(/\.v3-cmp-tb tr\.v3-cmp-fr th,[^{]*\.v3-cmp-tb td\.v3-cmp-one,[^{]*\{\s*grid-column: 1 \/ -1;/);
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin-t')).toContain('grid-template-columns: repeat(var(--n), minmax(0, 1fr));');
  });

  it('keeps the band compare was left from in view while the table scrolls sideways', () => {
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-tb tr.v3-cmp-band[data-here] div')).toContain('position: sticky;');
  });

  it('shows the repeated names on phones only', () => {
    expect(rule(css.slice(0, phoneAt), '.v3 .v3-cmp-pin')).toContain('display: none;');
    expect(rule(phone, '.v3 .v3-cmp-t .v3-cmp-pin')).toContain('position: sticky;');
    expect(rule(css.slice(0, phoneAt), '.v3 .v3-cmp-wide')).toContain('display: contents;');
  });
});
