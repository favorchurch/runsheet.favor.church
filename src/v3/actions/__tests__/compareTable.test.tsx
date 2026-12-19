/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
async function setup(editable = true) {
  const loaded = await plans();
  const slots: CompareSlot[] = [{ service: NINE, status: 'ready', plan: diffSourcePlan() }, ...OTHERS.map((service, i): CompareSlot => ({ service, status: 'ready', plan: loaded[i] }))];
  const onOpen = jest.fn();
  render(<CompareTable slots={slots} self={NINE} viewId="all" songTitle={() => ''} onOpen={onOpen} onRetry={() => undefined} editable={editable} />);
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
  it('has one column per service, each heading one link that opens it to edit', async () => {
    await setup();
    const table = screen.getByRole('table');
    expect(within(table.querySelector('thead')!).getAllByRole('columnheader')).toHaveLength(5);
    expect(document.querySelector<HTMLElement>('.v3-cmp-t')!.style.getPropertyValue('--n')).toBe('4');
    const heads = screen.getAllByRole('link', { name: /^Open .+ to edit$/ });
    expect(heads.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Open 9AM to edit', '/services/3301'],
      ['Open 11AM to edit', '/services/3302'],
      ['Open 4PM to edit', '/services/3303'],
      ['Open 6:30PM to edit', '/services/3304'],
    ]);
    expect(heads[2]).toHaveTextContent('4PMOpen');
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
    expect(onOpen).toHaveBeenCalledWith(3303, sermonIn4);
    // A modified click is the browser's: a new tab, not an in-app move.
    onOpen.mockClear();
    fireEvent.click(four, { metaKey: true });
    fireEvent.click(screen.getByRole('link', { name: 'Open 4PM to edit' }), { ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'Open 4PM to edit' }));
    expect(onOpen).toHaveBeenCalledWith(3303);
  });

  it('says Open without "to edit" to view-only people', async () => {
    await setup(false);
    expect(screen.getByRole('link', { name: 'Open 4PM' })).toHaveAttribute('href', '/services/3303');
    expect(screen.queryByRole('link', { name: /to edit$/ })).not.toBeInTheDocument();
  });
});
