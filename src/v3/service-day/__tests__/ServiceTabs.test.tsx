/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ServiceTabs, type ServiceTabsProps } from '../ServiceTabs';

const DAY = [
  { channelId: 1, text: '10AM' },
  { channelId: 2, text: '1PM' },
  { channelId: 3, text: '4PM' },
];
const preload = jest.fn();
const onSwitch = jest.fn();
const onOpenPressed = jest.fn();
const element = (over: Partial<ServiceTabsProps> = {}) => (
  <ServiceTabs services={DAY} openId={1} unsaved={new Set()} hrefOf={(id) => `/services/${id}?view=bulk`} preload={preload} onSwitch={onSwitch} onOpenPressed={onOpenPressed} readAt="a" {...over} />
);
const pass = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  // jsdom does not navigate.
  document.addEventListener('click', stop);
});
afterEach(() => {
  document.removeEventListener('click', stop);
  jest.useRealTimers();
});
const stop = (event: Event) => event.preventDefault();

it('are links in time order, the open one current, unsaved ones said and marked', () => {
  render(element({ unsaved: new Set([3]) }));
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/services/1?view=bulk', '/services/2?view=bulk', '/services/3?view=bulk']);
  expect(screen.getByRole('link', { name: '10AM' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: '4PM, unsaved changes' })).not.toHaveAttribute('aria-current');
});

it('reads the other services ahead once, again after a while, and a moment after a change', () => {
  const view = render(element());
  pass(300);
  expect(preload.mock.calls).toEqual([['/services/2?view=bulk'], ['/services/3?view=bulk']]);
  view.rerender(element({ readAt: 'b' }));
  pass(1000);
  view.rerender(element({ readAt: 'c' }));
  pass(3900);
  expect(preload).toHaveBeenCalledTimes(2);
  pass(200);
  expect(preload).toHaveBeenCalledTimes(4);
  pass(125_000);
  expect(preload).toHaveBeenCalledTimes(6);
});

it('switches on a press, and its own tab only says it was pressed', () => {
  render(element());
  fireEvent.click(screen.getByRole('link', { name: '4PM' }));
  expect(onSwitch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('link', { name: '10AM' }));
  expect(onSwitch).toHaveBeenCalledTimes(1);
  expect(onOpenPressed).toHaveBeenCalledTimes(1);
});

it('offline shows the day, reads nothing ahead and switches nowhere', () => {
  render(element({ offline: true }));
  pass(130_000);
  expect(preload).not.toHaveBeenCalled();
  const four = screen.getByRole('link', { name: '4PM' });
  expect(four).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(four);
  expect(onSwitch).not.toHaveBeenCalled();
});
