import { fireEvent, screen, within } from '@testing-library/react';

/** The services of the day, once the list is read and Compare can be chosen. */
export async function dayTabs() {
  await screen.findByRole('button', { name: 'More actions' });
  return screen.findByRole('navigation', { name: 'Services of this day' });
}

const timeOf = (name: string) => name.match(/\d{1,2}(?::\d{2})?\s?[AP]M/i)![0].replace(/:00/, '').replace(/\s/, '');
const sheet = () => screen.getByRole('dialog', { name: 'Compare with' });

/** Opens Compare in the More menu. */
export function openCompare() {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Compare' }));
}

/** Puts services in compare, or takes them out, by the More menu. Each is named with its time ("... · 11:00 AM · today"). */
export function pressCompare(names: string | string[], on = true) {
  openCompare();
  for (const name of [names].flat()) {
    const box = within(sheet()).getByRole<HTMLInputElement>('checkbox', { name: new RegExp('^' + timeOf(name)) });
    if (box.checked !== on) fireEvent.click(box);
  }
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Compare' }));
}

/** The services in compare, as the More menu shows them. A look only: the focus is left where it was. */
export function comparedServices(): string[] {
  const focused = document.activeElement;
  openCompare();
  const chosen = within(sheet())
    .getAllByRole<HTMLInputElement>('checkbox')
    .filter((box) => box.checked)
    .map((box) => box.closest('label')!.textContent!.match(/^\d{1,2}(?::\d{2})?[AP]M/)![0]);
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Close' }));
  if (focused instanceof HTMLElement) focused.focus();
  return chosen;
}
