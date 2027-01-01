/** @jest-environment jsdom */
import { render } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { ReactNode } from 'react';
import ServicesLoading from '@/app/(v3)/(list)/loading';
import { AppShell } from '@/v3/shell/AppShell';
import { ArrivalShell } from '../ArrivalShell';
import { ArrivalSkeleton } from '../ArrivalSkeleton';

/* The Services list has one set of loading shapes, wherever it is waited for (issue 647). */
jest.mock('next/navigation', () => ({ usePathname: () => '/services' }));
jest.mock('@/v3/services/services.css', () => ({}));

const read = (name: string) => fs.readFileSync(path.join(process.cwd(), 'src/v3', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const main = (page: ReactNode) => {
  const { container, unmount } = render(<AppShell user={{ name: 'Mara Santos', initials: 'MS', campus: 'Manila' }}>{page}</AppShell>);
  const html = container.querySelector('main')!.innerHTML;
  unmount();
  return html;
};

it('draws what the route draws, with the campus line and the filter line', () => {
  const shapes = main(<ArrivalSkeleton path="/services" />);
  expect(shapes).toBe(main(<ServicesLoading />));
  expect(shapes).toContain('Manila campus');
  expect(shapes).toContain('v3-fl-in');
});

it('keeps the place of the campus line while nobody is confirmed', () => {
  const { container } = render(<ArrivalShell path="/services" />);
  expect(container.querySelector('.v3-top-sub > .v3-ar-bar[aria-hidden]')).not.toBeNull();
  expect(container.querySelector('.v3-svcs-tools input:disabled')).not.toBeNull();
});

it('shows none of it for a runsheet', () => {
  expect(main(<ArrivalSkeleton path="/services/42" />)).not.toMatch(/v3-svcs|v3-ar-svcs|v3-fl/);
});

describe('its styles, on a page without services.css', () => {
  const sheet = read('arrival/skeleton/skeleton.css');
  const services = read('services/services.css');
  /** The declarations of a selector, in the plain sheet or in one width's rules, with the line's own names filled in. */
  function rules(css: string, selector: string, width?: string): Record<string, string> {
    const names = Object.fromEntries([...services.matchAll(/(--fl-[a-z-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]));
    const media = [...css.matchAll(/@media \(([^)]*)\) \{([\s\S]*?)\n\}/g)];
    const from = width ? media.filter(([, query]) => query === `min-width: ${width}`).map(([, , body]) => body).join('\n') : css.replace(/@media[^{]*\{[\s\S]*?\n\}/g, '');
    const found: Record<string, string> = {};
    for (const [, selectors, body] of from.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectors.split(',').some((one) => one.trim() === selector)) continue;
      for (const [, name, value] of body.matchAll(/([\w-]+):\s*([^;]+);/g)) if (!name.startsWith('--')) found[name] = value.replace(/var\((--fl-[a-z-]+)\)/g, (_, one) => names[one]);
    }
    return found;
  }

  it.each([
    ['.v3-fl', undefined],
    ['.v3-fl-in > svg', undefined],
    ['.v3-fl-in input', '600px'],
    ['.v3-fl-in', '600px'],
  ])('%s (%s) is as in services.css', (part, width) => {
    const own = rules(sheet, `.v3 .v3-ar-svcs ${part}`, width);
    expect(Object.keys(own).length).toBeGreaterThan(0);
    expect(own).toEqual(rules(services, `.v3 ${part}`, width));
  });

  it('the box and the page are as in services.css', () => {
    const { transition: _moves, ...box } = rules(services, '.v3 .v3-fl-in');
    expect(rules(sheet, '.v3 .v3-ar-svcs .v3-fl-in')).toEqual(box);
    expect(rules(sheet, '.v3 .v3-ar-svcs .v3-fl-in input')).toEqual({ ...rules(services, '.v3 .v3-fl-in input'), ...rules(services, '.v3 .v3-fl-in input:disabled') });
    expect(rules(sheet, '.v3 .v3-ar-svcs')).toEqual(rules(services, '.v3 .v3-svcs'));
    const tools = '.v3 .v3-svcs-tools:has(> .v3-fl)';
    expect(rules(sheet, '.v3 .v3-ar-svcs .v3-svcs-tools')).toEqual({ ...rules(services, '.v3 .v3-svcs-tools'), ...rules(services, tools) });
    expect(rules(sheet, '.v3 .v3-ar-svcs .v3-svcs-tools', '900px')).toEqual(rules(services, tools, '900px'));
  });

  it('reach only the shapes', () => {
    for (const [, selectors] of sheet.matchAll(/([^{}]+)\{[^{}]*\}/g))
      for (const one of selectors.split(',')) if (/v3-(svcs|fl)/.test(one)) expect(one).toContain('.v3-ar-svcs ');
  });
});
