/**
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import { countText, numberedIcon, setAppIconCount, showTabIconCount } from '../countIcons';

const ICON = fs.readFileSync(path.join(process.cwd(), 'src/app/icon.svg'), 'utf8');
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const href = () => document.querySelector('link[rel="icon"]')!.getAttribute('href')!;
const mockFetch = jest.fn();

beforeEach(() => {
  document.head.innerHTML = '<link rel="icon" href="/icon.svg?a" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-icon.png">';
  document.documentElement.style.setProperty('--count-bg', '#f45500');
  document.documentElement.style.setProperty('--count-ink', '#121411');
  mockFetch.mockReset().mockResolvedValue({ ok: true, text: async () => ICON });
  globalThis.fetch = mockFetch as never;
});

it('says 99+ above 99', () => {
  expect([1, 99, 100, 120].map(countText)).toEqual(['1', '99', '99+', '99+']);
});

it('leaves everything of the icon as it is and adds the number after it', () => {
  const svg = decodeURIComponent(numberedIcon(ICON, 120, '#f45500', '#121411').replace('data:image/svg+xml,', ''));
  expect(svg.startsWith(ICON.slice(0, ICON.lastIndexOf('</svg>')))).toBe(true);
  expect(svg).toContain('>9+</text></svg>');
  expect(decodeURIComponent(numberedIcon(ICON, 9, '#f45500', '#121411'))).toContain('>9</text></svg>');
  expect(decodeURIComponent(numberedIcon(ICON, 10, '#f45500', '#121411'))).toContain('>9+</text></svg>');
  expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull();
});

it('draws the count on the tab icon, also on an icon link a new page brings, and puts the icon back', async () => {
  const off = showTabIconCount(3);
  await flush();
  expect(decodeURIComponent(href())).toContain('>3</text>');
  expect(document.querySelector('link[rel="apple-touch-icon"]')).toHaveProperty('href', 'http://localhost/apple-icon.png');
  document.head.insertAdjacentHTML('beforeend', '<link rel="icon" href="/icon.svg?b">');
  await flush();
  await flush();
  const links = [...document.querySelectorAll('link[rel="icon"]')];
  expect(links.every((link) => link.getAttribute('href')!.startsWith('data:'))).toBe(true);
  off();
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/icon.svg?a', '/icon.svg?b']);
});

it('keeps the normal icon at 0, and when the icon cannot be read', async () => {
  showTabIconCount(0);
  await flush();
  expect(mockFetch).not.toHaveBeenCalled();
  document.head.innerHTML = '<link rel="icon" href="/other.svg">';
  mockFetch.mockRejectedValue(new Error('offline'));
  const off = showTabIconCount(2);
  await flush();
  expect(href()).toBe('/other.svg');
  off();
});

it('does nothing on the app icon where the browser has no badges, and takes a refusal quietly', async () => {
  expect(() => setAppIconCount(3)).not.toThrow();
  const setAppBadge = jest.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError'));
  Object.assign(navigator, { setAppBadge });
  setAppIconCount(3);
  await flush();
  expect(setAppBadge).toHaveBeenCalledWith(3);
});

it('has at least 4.5:1 between the number and its badge in both looks', () => {
  const tokens = fs.readFileSync(path.join(process.cwd(), 'src/v3/styles/tokens.css'), 'utf8');
  expect(tokens).toMatch(/--count-bg: var\(--accent\);\s*--count-ink: var\(--ink\);/);
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const accent = luminance(/--accent: (#\w{6})/.exec(tokens)![1]);
  const inks = [...tokens.matchAll(/\n  --ink: (#\w{6})/g)].map((m) => luminance(m[1]));
  expect(inks).toHaveLength(2);
  for (const ink of inks) expect((accent + 0.05) / (ink + 0.05)).toBeGreaterThanOrEqual(4.5);
});
