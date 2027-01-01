/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MASTER_TEMPLATE_SUFFIX } from '@/lib/runsheetTemplate';
import { isApplyPair } from '@/lib/v3/apply/targets';
import { diffServiceApi, diffSourcePlan } from '../fixtures/compareDiff';
import { CompareSheet } from '../CompareSheet';
import { CompareToggles } from '../CompareToggles';
import { compareOffers, copyTargets } from '../services';
import type { ServiceOption } from '../types';
import { useCompareSet } from '../useCompareSet';

/*
 * Compare on a Global runsheet (issue 601): the campus services of that day, then the other Global events. The rule
 * that says where changes may be written stays as it is.
 */
const NOW = new Date('2026-12-27T08:00:00+08:00');
const option = (channelId: number, title: string, day: string, time: string): ServiceOption => ({ channelId, name: `${title} // ${day} // ${time}`, time });
const GLOBAL = option(1, 'Global Prayer Night', 'December 27, 2026', '6PM');
const EVENING = option(2, 'MNL Sunday Service', 'December 27, 2026', '4PM');
const MORNING = option(3, 'MNL Sunday Service', 'December 27, 2026', '10AM');
const BRISBANE = option(4, 'BNE Sunday Service', 'December 27, 2026', '9AM');
const NEXT_WEEK = option(5, 'MNL Sunday Service', 'January 3, 2027', '10AM');
const FAR = option(6, 'Global Conference', 'March 5, 2027', '9AM');
const NEAR = option(7, 'GLB Leaders Night', 'December 20, 2026', '7PM');
const SAME_DAY = option(8, 'Global Kids Night', 'December 27, 2026', '6PM');
const UNNAMED = option(9, 'Prayer Night', 'December 27, 2026', '6PM');
const TEMPLATE: ServiceOption = { channelId: 10, name: 'Global Night' + MASTER_TEMPLATE_SUFFIX, time: '' };
const ALL = [FAR, NEAR, EVENING, GLOBAL, NEXT_WEEK, UNNAMED, MORNING, SAME_DAY, BRISBANE];
const ids = (services: readonly ServiceOption[]) => services.map((service) => service.channelId);

describe('what a Global runsheet is compared with', () => {
  it('is the campus services of its day by time, then the other Global events, the nearest day first', () => {
    expect(ids(compareOffers(GLOBAL, ALL))).toEqual([4, 3, 2, 8, 7, 6]);
  });

  it('is only what is listed for the person', () => {
    expect(ids(compareOffers(GLOBAL, [GLOBAL, BRISBANE]))).toEqual([4]);
    expect(compareOffers(GLOBAL, [GLOBAL])).toEqual([]);
  });

  it('is the other Global events when its name has no date', () => {
    expect(ids(compareOffers({ channelId: 20, name: 'Global Prayer Night' }, ALL))).toEqual(expect.arrayContaining([1, 6, 7, 8]));
    expect(compareOffers({ channelId: 20, name: 'Global Prayer Night' }, ALL)).toHaveLength(4);
  });

  it('is never a master template', () => {
    expect(ids(compareOffers(GLOBAL, [...ALL, TEMPLATE]))).not.toContain(10);
  });
});

it('offers on a campus runsheet what it did before: its own campus and day, and no Global event', () => {
  expect(ids(compareOffers(MORNING, ALL))).toEqual([2]);
  expect(compareOffers(MORNING, ALL)).toEqual(copyTargets(MORNING, ALL));
  expect(compareOffers(UNNAMED, ALL)).toEqual([]);
});

it('opens no way to write: Apply to the day offers and accepts nothing on or from a Global runsheet', () => {
  expect(copyTargets(GLOBAL, ALL)).toEqual([]);
  for (const other of ALL) {
    expect(isApplyPair(GLOBAL, other)).toBe(false);
    expect(isApplyPair(other, GLOBAL)).toBe(false);
  }
  expect(isApplyPair(MORNING, EVENING)).toBe(true);
  expect(ids(copyTargets(MORNING, ALL))).toEqual([2]);
});

it('names each service in the Compare list with its campus or day, and puts the picked ones beside this one', async () => {
  const plan = { ...diffSourcePlan(), channelId: GLOBAL.channelId, name: GLOBAL.name };
  const api = { ...diffServiceApi(''), listServices: async () => ({ success: true as const, services: ALL }) };
  const { result } = renderHook(() => useCompareSet({ plan, api, now: NOW, offline: false }));
  await waitFor(() => expect(result.current.listing).toBe('ready'));
  expect(result.current.toggles.map((toggle) => toggle.text)).toEqual(['BNE 9AM', 'MNL 10AM', 'MNL 4PM', '6PM', '7PM Sun 20 Dec', '9AM Fri 5 Mar']);

  const bar = render(<CompareToggles set={result.current} />);
  expect(screen.getByRole('group', { name: 'Services and events to compare with' })).toHaveTextContent('7PM Sun 20 Dec');
  bar.unmount();

  const onCompare = jest.fn();
  render(<CompareSheet set={result.current} onCompare={onCompare} onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /^BNE 9AM/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /^6PM.*Global Kids Night/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
  expect(onCompare).toHaveBeenCalledWith([4, 8]);
  act(() => result.current.apply([4, 8]));
  await waitFor(() => expect(ids(result.current.slots.map((slot) => slot.service as never))).toEqual([1, 4, 8]));
});
