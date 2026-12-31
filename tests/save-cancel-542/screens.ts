/**
 * What the real-screen specs share: the fake Rock for the run, a fresh pair of services for each test, a signed-in
 * browser, and a record of every request that could have written.
 */
import { generateSessionCookie } from '@auth0/nextjs-auth0/testing';
import { test as base, expect, type Page } from 'playwright/test';
import { PERSON, rock, startFake, versions, writes } from './fakeRock';

export { expect, rock, versions, writes };

const ROWS = [
  { title: 'Welcome', minutes: 5 },
  { title: 'Praise', minutes: 15 },
  { title: 'Message', minutes: 35 },
  { title: 'Offering', minutes: 5 },
  { title: 'Closing', minutes: 3 },
];

export type Route = '/services' | '/runsheet';

export interface Services {
  /** The service under test, and another of the same day. */
  here: number;
  other: number;
  /** The address of `here` on a route. */
  url: (route: Route) => string;
}

/** Channel ids are new for every test, so nothing the server kept of an earlier one is read again. */
let next = 100;

const manilaDay = (ahead: number) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(Date.now() + ahead * 86_400_000);

/**
 * Two services of one day. `/runsheet` offers only today's; `/services` is given one a week ahead. Their times are
 * late in the day and the browser's clock is put at 6 AM, so neither is running.
 */
function seed(route: Route): Services {
  rock.reset();
  versions.length = 0;
  next += 2;
  const day = manilaDay(route === '/runsheet' ? 0 : 7);
  const here = next;
  const other = next + 1;
  rock.seed(here, `MNL Sunday Service // ${day} // 9PM`, ROWS);
  rock.seed(other, `MNL Sunday Service // ${day} // 11PM`, ROWS);
  return { here, other, url: (to) => (to === '/services' ? `/services/${here}` : `/runsheet?service=${here}`) };
}

export interface Screens {
  /** Seeds the services, lets `prepare` add to them, and opens `here` on `route`. */
  open: (route: Route, prepare?: (services: Services) => void) => Promise<Services>;
  /** The Saves the browser sent: each request that carried a draft. */
  saves: () => number;
  /** Every request the browser sent that was not a read, for a failure to show. */
  sent: () => string[];
}

export const test = base.extend<{ screens: Screens }, { fake: void }>({
  fake: [
    async ({}, use) => {
      const stop = await startFake(Number(process.env.SAVE_REAL_ROCK_PORT));
      await use();
      await stop();
    },
    { scope: 'worker', auto: true },
  ],
  screens: async ({ page, context, baseURL }, use) => {
    const session = await generateSessionCookie(
      {
        user: {
          sub: `auth0|${PERSON.id}`,
          email: PERSON.email,
          email_verified: true,
          name: `${PERSON.firstName} ${PERSON.lastName}`,
          'https://auth.favor.church/rock_person_id': PERSON.id,
          'https://auth.favor.church/rock_person_found': true,
          'https://auth.favor.church/rock_person_ids': [PERSON.id],
        },
      },
      { secret: process.env.SAVE_REAL_SECRET! },
    );
    // Nothing beyond this machine: the app's own server, the fake Rock and the stand-in sign-in are all local.
    await context.route(
      (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
      (route) => route.abort(),
    );
    await context.addCookies([{ name: 'appSession', value: session, url: baseURL! }]);
    await context.addInitScript(() => window.localStorage.setItem('runsheet.welcome.v1', '1'));

    let carried = 0;
    const sent: string[] = [];
    page.on('request', (request) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return;
      sent.push(`${request.method()} ${request.url()}`);
      // The draft's Save is the one request whose body names the draft.
      if (request.postData()?.includes('"saveKey"')) carried += 1;
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await use({
      open: async (route, prepare) => {
        const services = seed(route);
        prepare?.(services);
        const now = new Date();
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
        await page.clock.setFixedTime(new Date(`${day}T06:00:00+08:00`));
        await page.goto(services.url(route));
        await expect(flow(page)).toBeVisible({ timeout: 120_000 });
        // The dev server's own badge floats over the page and would cover a control.
        await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
        return services;
      },
      saves: () => carried,
      sent: () => sent,
    });
    expect(errors).toEqual([]);
  },
});

// ---- the screens ----

export const flow = (page: Page) => page.getByRole('list', { name: 'Service flow' });
export const row = (page: Page, title: string) => page.locator('.v3-ws-list > li.v3-ws-item').filter({ hasText: title }).first();
export const editor = (page: Page) => page.locator('.v3-ed');
export const table = (page: Page) => page.getByRole('table', { name: 'Table grid' });
export const tableBar = (page: Page) => page.locator('.v3-dbar');
export const reorderBar = (page: Page) => page.locator('.v3-wsbar[data-state="reorder"]');
export const view = (page: Page, name: 'Cards' | 'Table') => page.getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true });

/** Puts the day's other service beside this one: Compare in the More menu, where it is chosen already. */
export async function compare(page: Page) {
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compare' }).click();
  await page.getByRole('dialog', { name: 'Compare with' }).getByRole('button', { name: 'Compare', exact: true }).click();
}

export async function expand(page: Page, title: string) {
  const header = row(page, title).locator('.v3-act-h');
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
}

export async function openEditor(page: Page, title: string) {
  await expand(page, title);
  await row(page, title).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor(page).locator('.v3-ed-b:not([inert])')).toBeVisible();
}

export async function rowMenu(page: Page, title: string, item: string) {
  await expand(page, title);
  await row(page, title).getByRole('button', { name: `More actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

export async function typeMinutes(page: Page, title: string, value: string) {
  const box = table(page).getByRole('textbox', { name: `Duration, ${title}` });
  // A press lands on the cell, which the number's own box covers: it selects, and F2 opens it.
  await box.locator('xpath=ancestor::td[1]').click();
  await page.keyboard.press('F2');
  await box.fill(value);
  await page.keyboard.press('Enter');
}

/** Time for a send of its own to have left, had the screen any. */
export const pause = (page: Page) => page.waitForTimeout(3_000);
