/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import { HOME_RETURN_KEY, HomeDayScreen, markHistoryStep } from '../HomeDayScreen';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/' }));

const cues = (n: number, base = 1) =>
  Array.from({ length: n }, (_, i) => ({
    id: base + i,
    title: `Cue ${i + 1}`,
    time: `10:${String(i).padStart(2, '0')}`,
  }));

const card = (id: number, extra: Partial<HomeServiceCard> = {}): HomeServiceCard => ({
  id,
  heading: id === 1 ? '10 AM' : '4 PM',
  meta: 'Crowne · Sunday service',
  serving: null,
  rundown: { state: 'ready', cues: cues(3, id * 100) },
  href: `/services/${id}`,
  ...extra,
});

const ready = (cards: HomeServiceCard[]): HomeDay => ({
  state: 'ready',
  date: '2026-12-20',
  heading: 'Sunday, Dec 20',
  meta: ['Manila', 'Crowne', `${cards.length} services`],
  cards,
});

function renderDay(day: HomeDay) {
  return render(
    <main className="v3-main">
      <HomeDayScreen day={day} online />
    </main>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  refresh.mockReset();
});

describe('Home R1 screen', () => {
  it('heads the page with the next service day, its date and the day line', () => {
    renderDay(ready([card(1), card(2)]));
    expect(screen.getByRole('heading', { level: 1, name: 'Runsheet Home' })).toBeInTheDocument();
    expect(screen.getByText('Next service day')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Sunday, Dec 20' })).toBeInTheDocument();
    expect(screen.getByText('Manila')).toBeInTheDocument();
    expect(screen.getByText('2 services')).toBeInTheDocument();
  });

  it('keeps the page bar and the page as direct children of main, like the other pages', () => {
    const { container } = renderDay(ready([card(1)]));
    const main = container.querySelector('.v3-main') as HTMLElement;
    expect([...main.children].map((el) => el.className.split(' ')[0])).toEqual(['v3-top', 'v3-page']);
  });

  it('shows one card per service, in the order given, each a labelled article with a heading', () => {
    renderDay(ready([card(1), card(2)]));
    const articles = screen.getAllByRole('article');
    expect(articles.map((a) => a.getAttribute('aria-labelledby'))).toEqual([
      'v3-hd-title-1 v3-hd-meta-1',
      'v3-hd-title-2 v3-hd-meta-2',
    ]);
    expect(articles.map((a) => within(a).getByRole('heading', { level: 3 }).textContent)).toEqual(['10 AM', '4 PM']);
  });

  it('lists the whole rundown as an ordered list with its times and count', () => {
    const long = cues(25);
    renderDay(ready([card(1, { rundown: { state: 'ready', cues: long } })]));
    const list = screen.getByRole('list');
    expect(list.tagName).toBe('OL');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(long.map((c) => `${c.time}${c.title}`));
    expect(screen.getByText('25 cues')).toBeInTheDocument();
  });

  it('leaves the time column out when the runsheet has no times of its own', () => {
    renderDay(
      ready([
        card(1, {
          rundown: {
            state: 'ready',
            cues: [{ id: 1, title: 'Welcome', time: null }],
          },
        }),
      ]),
    );
    expect(screen.getByRole('listitem').textContent).toBe('Welcome');
    expect(screen.getByText('1 cue')).toBeInTheDocument();
  });

  it('tells a runsheet with no cues yet apart from one that failed to load', () => {
    renderDay(ready([card(1, { rundown: { state: 'empty' } }), card(2, { rundown: { state: 'error' } })]));
    const [first, second] = screen.getAllByRole('article');
    expect(within(first).getByText('No rundown yet.')).toBeInTheDocument();
    expect(within(second).getByText('Couldn’t load this rundown.')).toBeInTheDocument();
    expect(screen.queryByText(/cues?$/)).toBeNull();
  });

  it('marks serving only on the service the person serves, with their role when known', () => {
    renderDay(ready([card(1), card(2, { serving: { role: 'Troubleshooters' } })]));
    const [first, second] = screen.getAllByRole('article');
    expect(within(first).queryByText('You’re serving')).toBeNull();
    expect(within(second).getByText('You’re serving')).toBeInTheDocument();
    expect(within(second).getByText('· Troubleshooters')).toBeInTheDocument();
  });

  it('says You’re serving without a role when the role is unknown', () => {
    renderDay(ready([card(1, { serving: { role: '' } })]));
    expect(screen.getByText('You’re serving').parentElement?.textContent).toBe('You’re serving');
  });

  it('gives each card exactly one link, to the existing full runsheet route, named by the service', () => {
    renderDay(ready([card(1), card(2)]));
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/services/1', '/services/2']);
    expect(links[0]).toHaveAccessibleName('10 AM Crowne · Sunday service Open full runsheet');
  });

  it('tells two services at the same time apart by venue in the card and link names', () => {
    renderDay(
      ready([
        card(1, { heading: '11:30 AM', meta: 'Crowne · Sunday service' }),
        card(2, { heading: '11:30 AM', meta: 'Metrotent · Sunday service' }),
      ]),
    );
    const names = screen.getAllByRole('link').map((a) => a.textContent && a.getAttribute('aria-labelledby'));
    expect(new Set(names).size).toBe(2);
    expect(screen.getAllByRole('link')[1]).toHaveAccessibleName(
      '11:30 AM Metrotent · Sunday service Open full runsheet',
    );
    expect(screen.getByRole('article', { name: '11:30 AM Crowne · Sunday service' })).toBeInTheDocument();
  });

  it('remembers the opened card and restores focus and scroll on Back', () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const day = ready([card(1), card(2)]);
    const first = renderDay(day);
    Object.defineProperty(window, 'scrollY', {
      value: 640,
      configurable: true,
    });
    fireEvent.click(screen.getAllByRole('link')[1]);
    expect(JSON.parse(window.sessionStorage.getItem(HOME_RETURN_KEY) as string)).toEqual({ id: 2, y: 640 });
    first.unmount();

    // Home can take a while to render after Back; the restore does not depend on a clock.
    markHistoryStep(true);
    renderDay(day);
    expect(scrollTo).toHaveBeenCalledWith(0, 640);
    expect(screen.getAllByRole('link')[1]).toHaveFocus();
    expect(window.sessionStorage.getItem(HOME_RETURN_KEY)).toBeNull();
    scrollTo.mockRestore();
  });

  it('does not move focus when Home is reached by a fresh visit rather than Back', () => {
    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id: 2, y: 100 }));
    markHistoryStep(false);
    renderDay(ready([card(1), card(2)]));
    expect(document.body).toHaveFocus();
  });

  it('restores on a real Back that lands on Home, and not on a history step to another page', () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const day = ready([card(1), card(2)]);

    window.history.pushState({}, '', '/services/2');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState({}, '', '/');
    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id: 2, y: 300 }));
    const away = renderDay(day);
    expect(scrollTo).not.toHaveBeenCalled();
    away.unmount();

    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id: 2, y: 300 }));
    window.dispatchEvent(new PopStateEvent('popstate'));
    renderDay(day);
    expect(scrollTo).toHaveBeenCalledWith(0, 300);
    expect(screen.getAllByRole('link')[1]).toHaveFocus();
    scrollTo.mockRestore();
  });

  it('shows No upcoming service with a way to Services', () => {
    renderDay({ state: 'none', campusName: 'Manila' });
    expect(screen.getByRole('heading', { level: 2, name: 'No upcoming service' })).toBeInTheDocument();
    expect(screen.getByText('When a service is scheduled for this campus, it’ll show here.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Services' })).toHaveAttribute('href', '/services');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('shows a load error, not an empty day, when the services could not be read', () => {
    renderDay({ state: 'error', campusName: 'Manila' });
    expect(screen.getByRole('alert')).toHaveTextContent('Your next service day could not be loaded.');
    expect(screen.queryByText('No upcoming service')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('shows the offline strip above the page bar when offline', () => {
    const { container } = render(
      <main className="v3-main">
        <HomeDayScreen day={ready([card(1)])} online={false} loadedAt="9:46 AM" />
      </main>,
    );
    expect(container.querySelector('.v3-main')?.firstElementChild).toHaveClass('v3-offline-strip');
    expect(screen.getByText('Offline. Showing what was last confirmed at 9:46 AM.')).toBeInTheDocument();
  });

  it('marks a running service Live on its own card and calls the day Today', () => {
    render(
      <main className="v3-main">
        <HomeDayScreen day={ready([card(1), card(2)])} online liveIds={[1]} />
      </main>,
    );
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.queryByText('Next service day')).toBeNull();
    const cards = screen.getAllByRole('article');
    expect(within(cards[0]).getByText('Live')).toBeInTheDocument();
    expect(within(cards[1]).queryByText('Live')).toBeNull();
  });

  it('shows no Live marker when nothing runs', () => {
    renderDay(ready([card(1)]));
    expect(screen.queryByText('Live')).toBeNull();
  });
});
