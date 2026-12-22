/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES } from '../fixtures/compareDiff';
import { compareService, useCompareSet } from '../useCompareSet';

const NOW = new Date('2026-12-13T08:00:00+08:00');
const [, ELEVEN, FOUR, SIX, EARLIER, BRISBANE] = DIFF_SERVICES;

function setup() {
  const plan = diffSourcePlan();
  const api = diffServiceApi('');
  return renderHook(() => useCompareSet({ plan, api, now: NOW, offline: false }));
}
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

  it('keeps the four-service cap when several are added before a re-render', () => {
    const { result } = setup();
    act(() => {
      for (const option of [ELEVEN, FOUR, SIX, EARLIER, BRISBANE]) result.current.add(option);
    });
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId, SIX.channelId]);
  });

  it('an address naming a service already added, and one twice, adds each once', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.listing).toBe('ready'));
    act(() => result.current.add(ELEVEN));
    act(() => result.current.apply([ELEVEN.channelId, FOUR.channelId, FOUR.channelId]));
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId]);
  });

  it('restoring drops this service and repeats', () => {
    const { result } = setup();
    const eleven = compareService(ELEVEN, NOW);
    act(() => result.current.restore([eleven, result.current.self, eleven, compareService(FOUR, NOW)]));
    expect(ids(result.current.slots)).toEqual([3301, ELEVEN.channelId, FOUR.channelId]);
  });
});
