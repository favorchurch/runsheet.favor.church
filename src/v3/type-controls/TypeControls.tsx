'use client';

import { useEffect, useRef, useState } from 'react';
import { FONT_NAMES, otherFont, sizeStep, stepSize, MAX_SIZE, MIN_SIZE } from './prefs';
import { applyStoredTypePrefs, setTypePrefs, useTypePrefs } from './useTypePrefs';

const SAY_MS = 1500;

/**
 * Floating Font and A- | A+ buttons (issue 322, C1, C2, C5): Font above, text size below. They change
 * only the Runsheet content (Timeline rows and the grid body), on this device, for every role. Each
 * change is announced in a short chip above the stack. Render it right after the View button.
 */
export function TypeControls() {
  const prefs = useTypePrefs();
  // The chip keeps its last words while it fades out.
  const [say, setSay] = useState<{ text: string; on: boolean }>({ text: '', on: false });
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The boot script runs only on a full page load: entering a V3 screen by client navigation from a
  // classic page applies the saved choice here.
  // It reads storage, never the hydration default, so nothing flashes back to Default.
  useEffect(() => applyStoredTypePrefs(), []);

  const announce = (text: string) => {
    setSay({ text, on: true });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSay((current) => ({ ...current, on: false })), SAY_MS);
  };

  const resize = (direction: -1 | 1) => {
    const next = stepSize(prefs.size, direction);
    if (next === null) return;
    setTypePrefs({ ...prefs, size: next });
    announce(`Text size: ${sizeStep(next).name}`);
  };

  const switchFont = () => {
    const font = otherFont(prefs.font);
    setTypePrefs({ ...prefs, font });
    announce(`Font: ${FONT_NAMES[font]}`);
  };

  const atMin = prefs.size <= MIN_SIZE;
  const atMax = prefs.size >= MAX_SIZE;

  return (
    <div className="tc-float">
      <button
        type="button"
        className="tc-font"
        aria-label={`Font: ${FONT_NAMES[prefs.font]}. Switch to ${FONT_NAMES[otherFont(prefs.font)]}`}
        onClick={switchFont}
      >
        Font
      </button>
      <div className="tc-size" role="group" aria-label="Runsheet text size">
        <button type="button" aria-label="Smaller text" aria-disabled={atMin} onClick={() => resize(-1)}>
          <span className="tc-a-s" aria-hidden="true">
            A
          </span>
          <span className="tc-sign" aria-hidden="true">
            −
          </span>
        </button>
        <button type="button" aria-label="Larger text" aria-disabled={atMax} onClick={() => resize(1)}>
          <span className="tc-a-l" aria-hidden="true">
            A
          </span>
          <span className="tc-sign" aria-hidden="true">
            +
          </span>
        </button>
      </div>
      <span className="tc-size-say" role="status" aria-live="polite" data-on={say.on ? '' : undefined}>
        {say.text}
      </span>
    </div>
  );
}
