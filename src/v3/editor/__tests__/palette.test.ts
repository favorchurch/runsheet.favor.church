import { HIGHLIGHT_COLOURS, TEXT_COLOURS } from '../palette';

/** The values the current runsheet editor (src/components/runsheet/RichTextToolbar.tsx) stores. */
describe('content colours', () => {
  it('are the legacy text colours, so text coloured in either editor reads the same', () => {
    expect(TEXT_COLOURS.map((c) => c.value)).toEqual([null, '#475569', '#dc2626', '#ea580c', '#b45309', '#15803d', '#1d4ed8', '#1e293b', '#be185d']);
  });

  it('are the legacy highlight colours', () => {
    expect(HIGHLIGHT_COLOURS.map((c) => c.value)).toEqual([null, '#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#cbd5e1', '#e2e8f0']);
  });
});
