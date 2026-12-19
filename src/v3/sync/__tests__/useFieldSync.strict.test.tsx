/**
 * @jest-environment jsdom
 */
import { StrictMode, useEffect } from 'react';
import { act, render } from '@testing-library/react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import type { FieldSaveRequest, FieldSyncSnapshot } from '../fieldSync';
import { summarize } from '../fieldSync';
import { useFieldSync } from '../useFieldSync';

const HISTORY = { recorded: false, reason: 'unconfigured' as const };

function Editor({ save, onSnapshot }: { save: (r: FieldSaveRequest) => Promise<SaveFieldResult>; onSnapshot: (s: FieldSyncSnapshot) => void }) {
  const { sync, snapshot } = useFieldSync({ save, online: true, debounceMs: 100 });
  onSnapshot(snapshot);
  useEffect(() => {
    sync.edit(11, 'DURATION', '46', '45');
  }, [sync]);
  return null;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// React strict mode (on in next dev) mounts, cleans up and mounts again with the same refs.
// The save engine must keep sending after that.
it.each([
  ['without StrictMode', false],
  ['under StrictMode', true],
])('sends a field edit %s', async (_label, strict) => {
  const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  let last: FieldSyncSnapshot | null = null;
  const tree = <Editor save={save} onSnapshot={(s) => (last = s)} />;
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][0]).toMatchObject({ itemId: 11, field: 'DURATION', value: '46' });
  expect(summarize(last!).kind).toBe('saved');
});
