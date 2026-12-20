'use client';

import { useLayoutEffect, type ReactNode } from 'react';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';
import { TypeControlsStartOpen } from '@/v3/type-controls/TypeControls';
import { DEFAULT_TYPE_PREFS, type TypeFont } from '@/v3/type-controls/prefs';
import { setTypePrefs } from '@/v3/type-controls/useTypePrefs';

/**
 * Issue 346 renders (Gold Stamped Aa text sheet, R6): the Aa button and Text sheet on the Timeline or the
 * view-only Table, closed or open, at a text size and font. The viewport is the render's own (set by the
 * capture); the page behind the controls is the shared live-edit fixture, so it differs from the stamped
 * renders' captured page. The controls, their sizes, positions and motion are the real ones.
 */
export interface A346Options {
  /** The view-only Table instead of the Timeline. */
  table?: boolean;
  /** Starts with the Text sheet open. */
  open?: boolean;
  /** Text size step, -3 to 3. */
  size?: number;
  /** A picked font. */
  font?: TypeFont;
}

/** Sets this device's text choice for the render and puts it back when the render goes. */
function StartingPrefs({ size, font, children }: { size: number; font?: TypeFont; children: ReactNode }) {
  useLayoutEffect(() => {
    setTypePrefs({ size, font: font ?? null });
    return () => setTypePrefs(DEFAULT_TYPE_PREFS);
  }, [size, font]);
  return <>{children}</>;
}

export function A346Screen({ table = false, open = false, size = 0, font }: A346Options) {
  const page: R6Options = table ? { role: 'volunteer', entry: 'tab', bulk: true } : { entry: 'tab' };
  return (
    <StartingPrefs size={size} font={font}>
      <TypeControlsStartOpen.Provider value={open}>
        <R6Screen {...page} />
      </TypeControlsStartOpen.Provider>
    </StartingPrefs>
  );
}
