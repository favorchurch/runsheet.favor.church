/**
 * Text and highlight colours a runsheet cell can carry. These are content, stored in Rock inside the
 * rich text (`style="color: …"`), not interface colours, so they are not design tokens: they are the
 * exact values the current runsheet editor writes (src/components/runsheet/RichTextToolbar.tsx), so
 * text coloured in either editor reads the same in both. Kept as RGB triples; __tests__/palette.test.ts
 * pins them to the legacy hex values.
 */

export interface ContentColour {
  label: string;
  /** CSS colour as stored, or null for "remove". */
  value: string | null;
}

type Rgb = readonly [number, number, number];

function hex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

const TEXT: ReadonlyArray<[string, Rgb]> = [
  ['Slate', [71, 85, 105]],
  ['Red', [220, 38, 38]],
  ['Orange', [234, 88, 12]],
  ['Amber', [180, 83, 9]],
  ['Green', [21, 128, 61]],
  ['Blue', [29, 78, 216]],
  ['Charcoal', [30, 41, 59]],
  ['Pink', [190, 24, 93]],
];

const HIGHLIGHT: ReadonlyArray<[string, Rgb]> = [
  ['Yellow', [254, 240, 138]],
  ['Green', [187, 247, 208]],
  ['Blue', [191, 219, 254]],
  ['Pink', [251, 207, 232]],
  ['Orange', [254, 215, 170]],
  ['Charcoal', [203, 213, 225]],
  ['Grey', [226, 232, 240]],
];

export const TEXT_COLOURS: readonly ContentColour[] = [
  { label: 'Default colour', value: null },
  ...TEXT.map(([label, rgb]) => ({ label, value: hex(rgb) })),
];

export const HIGHLIGHT_COLOURS: readonly ContentColour[] = [
  { label: 'No highlight', value: null },
  ...HIGHLIGHT.map(([label, rgb]) => ({ label, value: hex(rgb) })),
];
