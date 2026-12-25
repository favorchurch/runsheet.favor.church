'use client';

import { MAX_SIZE, MIN_SIZE, sizeStep, stepSize } from './prefs';
import { setTypePrefs, useTypePrefs } from './useTypePrefs';

/** The size as a whole percentage of the Default size: 63, 75, 88, 100, 113, 125, 150. */
export function sizePercent(size: number): number {
  return Math.round(sizeStep(size).scale * 100);
}

/**
 * A-, the size as a percentage, A+: the one text size control, shared by the Aa sheet and the welcome.
 * A step applies and saves at once and keeps the picked font, and `onSay` gets the words to announce.
 */
export function SizeControl({ onSay }: { onSay: (words: string) => void }) {
  const prefs = useTypePrefs();

  const resize = (direction: -1 | 1) => {
    const next = stepSize(prefs.size, direction);
    if (next === null) return;
    setTypePrefs({ ...prefs, size: next });
    onSay(`Text size: ${sizeStep(next).name}, ${sizePercent(next)}%`);
  };

  return (
    <div className="tc-size" role="group" aria-label="Runsheet text size">
      <button type="button" aria-label="Smaller text" aria-disabled={prefs.size <= MIN_SIZE} onClick={() => resize(-1)}>
        <span className="tc-a-s" aria-hidden="true">
          A
        </span>
        <span className="tc-sign" aria-hidden="true">
          −
        </span>
      </button>
      <span className="tc-size-n">{sizePercent(prefs.size)}%</span>
      <button type="button" aria-label="Larger text" aria-disabled={prefs.size >= MAX_SIZE} onClick={() => resize(1)}>
        <span className="tc-a-l" aria-hidden="true">
          A
        </span>
        <span className="tc-sign" aria-hidden="true">
          +
        </span>
      </button>
    </div>
  );
}
