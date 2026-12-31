import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/*
 * The services of the day in the second bar, in either view: Cards has the compare toggles ("9AM with [11AM]"), the
 * Table has tabs, and Compare in its More menu.
 */
const TOGGLES = 'Services on the same day';
const TABS = 'Services of this day';
const inCards = () => screen.queryByRole('group', { name: TOGGLES });

/** The compare toggles or the tabs, once the list is read and Compare can be chosen. */
export async function dayBar() {
  return waitFor(() => {
    const toggles = inCards();
    if (toggles) return toggles;
    // The tabs can be there before the list is.
    screen.getByRole('button', { name: 'More actions' });
    return screen.getByRole('navigation', { name: TABS });
  });
}

const timeOf = (name: string) => name.match(/\d{1,2}(?::\d{2})?\s?[AP]M/i)![0].replace(/:00/, '').replace(/\s/, '');
const sheet = () => screen.getByRole('dialog', { name: 'Compare with' });

/** Opens Compare in the Table's More menu. */
export function openCompare() {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Compare' }));
}

/** Puts services in compare, or takes them out. Each is named with its time ("... · 11:00 AM · today"). */
export function pressCompare(names: string | string[], on = true) {
  if (inCards()) {
    for (const name of [names].flat()) {
      const toggle = within(inCards()!).getByText(timeOf(name), { selector: 'button' });
      if ((toggle.getAttribute('aria-pressed') === 'true') !== on) fireEvent.click(toggle);
    }
    return;
  }
  openCompare();
  for (const name of [names].flat()) {
    const box = within(sheet()).getByRole<HTMLInputElement>('checkbox', { name: new RegExp('^' + timeOf(name)) });
    if (box.checked !== on) fireEvent.click(box);
  }
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Compare' }));
}

/** The services in compare, as the toggles of Cards show them. */
export function comparedServices(): (string | null)[] {
  return within(inCards()!)
    .getAllByRole('button', { pressed: true })
    .map((toggle) => toggle.textContent);
}
