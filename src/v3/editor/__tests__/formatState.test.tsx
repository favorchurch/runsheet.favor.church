/**
 * @jest-environment jsdom
 */
// Issue 556: every key press is an editor transaction, and one that changes no mark must draw nothing again.
import { act, renderHook } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { useFormatState } from '../FormatBar';

function fakeEditor() {
  const listeners = new Map<string, Set<() => void>>();
  const marks = { active: new Set<string>(), style: {} as Record<string, string> };
  const editor = {
    isDestroyed: false,
    isFocused: true,
    isActive: (name: unknown) => typeof name === 'string' && marks.active.has(name),
    getAttributes: () => marks.style,
    on: (event: string, listener: () => void) => void (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(listener),
    off: (event: string, listener: () => void) => void listeners.get(event)?.delete(listener),
  };
  const emit = (event: string) => act(() => listeners.get(event)?.forEach((listener) => listener()));
  return { editor: editor as unknown as Editor, raw: editor, marks, emit };
}

describe('useFormatState', () => {
  it('draws nothing again for transactions that change no mark', () => {
    const { editor, emit } = fakeEditor();
    let draws = 0;
    const { result } = renderHook(() => {
      draws += 1;
      return useFormatState(editor);
    });
    const first = result.current;
    const before = draws;
    for (let i = 0; i < 200; i += 1) emit('transaction');
    emit('selectionUpdate');
    // React may call the hook once more before it settles on the kept value.
    expect(draws - before).toBeLessThanOrEqual(1);
    expect(result.current).toBe(first);
  });

  it('still follows each mark, the colours and the focus', () => {
    const { editor, raw, marks, emit } = fakeEditor();
    const { result } = renderHook(() => useFormatState(editor));
    marks.active.add('bold');
    emit('transaction');
    expect(result.current).toMatchObject({ bold: true, italic: false });
    marks.style = { color: '#c00', backgroundColor: '#ff0' };
    emit('selectionUpdate');
    expect(result.current).toMatchObject({ bold: true, color: '#c00', highlight: '#ff0' });
    raw.isFocused = false;
    emit('blur');
    expect(result.current).toMatchObject({ bold: false, color: null, highlight: null });
  });
});
