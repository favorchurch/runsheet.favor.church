/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES } from '../fixtures/compareDiff';
import { compareService, useCompareSet } from '../useCompareSet';

const NOW = new Date('2026-12-13T08:00:00+08:00');
const [, ELEVEN, FOUR, SIX, EARLIER, BRISBANE] = DIFF_SERVICES;

function setup(initial?: readonly number[]) {
  const plan = diffSourcePlan();
  const api = diffServiceApi('');
  return renderHook(() => useCompareSet({ plan, api, now: NOW, offline: false, initial }));
}
const allReady = (slots: ReadonlyArray<{ status: string }>) => slots.every((slot) => slot.status === 'ready');
const ids = (slots: ReadonlyArray<{ service: { channelId: number } }>) => slots.map((slot) => slot.service.channelId);

describe('useCompareSet never holds one service twice', () => {
  it('two adds of one service before a re-render leave one column', async () => {
    const { result } = setup();
    act(() => {
      result.current.add(ELEVEN);
      result.current.add(ELEVEN);
    });
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId]);
    await waitFor(() => expect(result.current.slots.map((slot) => slot.status)).toEqual(['ready', 'ready']));
  });

  it('keeps the four-service cap when several are added before a re-render', async () => {
    const { result } = setup();
    act(() => {
      for (const option of [ELEVEN, FOUR, SIX, EARLIER, BRISBANE]) result.current.add(option);
    });
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
    await waitFor(() => expect(allReady(result.current.slots)).toBe(true));
  });

  it('two arrivals in one commit, each blind to the other, add a service once', async () => {
    // The starting services and the address both wait for the list, then add from the same stale view.
    const { result } = setup([ELEVEN.channelId]);
    act(() => result.current.apply([ELEVEN.channelId]));
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId]);
  });

  it('adds a service named twice among the starting services once', async () => {
    const { result } = setup([ELEVEN.channelId, ELEVEN.channelId]);
    await waitFor(() => expect(result.current.slots.length).toBeGreaterThan(1));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId]);
  });

  it('caps an address after dropping this service and repeats, so none takes a place', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.listing).toBe('ready'));
    act(() => result.current.apply([3301, ELEVEN.channelId, ELEVEN.channelId, FOUR.channelId, SIX.channelId]));
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
  });

  it('apply drops this service from four named others and keeps the first three', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.listing).toBe('ready'));
    act(() => result.current.apply([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId, EARLIER.channelId]));
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
  });

  it('apply keeps the first three of four others when this service is not among them', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.listing).toBe('ready'));
    act(() => result.current.apply([ELEVEN.channelId, FOUR.channelId, SIX.channelId, EARLIER.channelId]));
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
  });

  it('restoring drops this service and repeats, holds four and reads each one', async () => {
    const { result } = setup();
    const [eleven, four, six, earlier] = [ELEVEN, FOUR, SIX, EARLIER].map((option) => compareService(option, NOW));
    act(() => result.current.restore([eleven, result.current.self, eleven, four, six, earlier]));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
    await waitFor(() => expect(allReady(result.current.slots)).toBe(true));
  });
});
