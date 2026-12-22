'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { LOOKS, LOOK_NAMES, type Look } from './look';
import { FONT_NAMES, fontInEffect, sizeStep, stepSize, MAX_SIZE, MIN_SIZE, type TypeFont, type TypeSurface } from './prefs';
import { setLook, useLook } from './useLook';
import { applyStoredTypePrefs, setTypePrefs, useTypePrefs } from './useTypePrefs';

const SAY_MS = 1500;
const FONTS: readonly TypeFont[] = ['inter', 'favor'];

/** Fixtures only (issue 346 renders): the Text sheet starts open. Real screens never set it. */
export const TypeControlsStartOpen = createContext(false);

/** The size as a whole percentage of the Default size: 63, 75, 88, 100, 113, 125, 150. */
export function sizePercent(size: number): number {
  return Math.round(sizeStep(size).scale * 100);
}

/**
 * One round "Aa" button, bottom right (issue 322; Rico's mobile prototype, Dec 2026). It opens a small
 * Text sheet with Look (Green or Classic, issue 302), Font (Inter or Favorvetica) and Size (A-, the size as a
 * percentage, A+). Font and Size change only the Runsheet content (Timeline rows, the grid body and the compare
 * table); Look changes the colours of the whole app. All are kept on this device, for every role. Each change is also announced for screen readers. Render it right after the View button.
 * `surface` says what is on screen, so with no font picked the pressed Font button is the font that
 * surface shows by default (Favorvetica on the Timeline, Inter in the grid and compare table).
 *
 * Issue 346 (Gold Stamp R6): the button never moves. Open, it turns into a close X and the sheet grows
 * out of it (a circle reveal in CSS); closed, the sheet stays mounted but hidden and inert, so a tap
 * part-way reverses the motion from where it is.
 */
export function TypeControls({ surface = 'timeline' }: { surface?: TypeSurface }) {
  const prefs = useTypePrefs();
  const look = useLook();
  const shown = fontInEffect(prefs, surface);
  const startOpen = useContext(TypeControlsStartOpen);
  const [open, setOpen] = useState(startOpen);
  // The announcement keeps its last words while it fades out.
  const [say, setSay] = useState<{ text: string; on: boolean }>({ text: '', on: false });
  const timer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetId = useId();
  // A fixture that starts open has no press behind it, so focus stays where it is.
  const skipFocus = useRef(startOpen);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The boot script runs only on a full page load: entering a V3 screen by client navigation from a
  // classic page applies the saved choice here.
  // It reads storage, never the hydration default, so nothing flashes back to Default.
  useEffect(() => applyStoredTypePrefs(), []);

  // Escape or a press outside closes the sheet. Focus moves in on open: to the chosen font. Escape
  // returns it to the button; a press outside leaves it where the person tapped.
  useEffect(() => {
    if (!open) return;
    if (skipFocus.current) skipFocus.current = false;
    else sheetRef.current?.querySelector<HTMLButtonElement>('[data-font][aria-pressed="true"]')?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      // Focus order while open: Green, Classic, Inter, Favorvetica, A-, A+, the X, then round again.
      const stops = [...(sheetRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []), ...(buttonRef.current ? [buttonRef.current] : [])];
      const at = stops.indexOf(document.activeElement as HTMLButtonElement);
      event.preventDefault();
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    };
    const onDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      buttonRef.current?.focus();
    } else {
      setOpen(true);
    }
  };

  const announce = (text: string) => {
    setSay({ text, on: true });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSay((current) => ({ ...current, on: false })), SAY_MS);
  };

  const resize = (direction: -1 | 1) => {
    const next = stepSize(prefs.size, direction);
    if (next === null) return;
    setTypePrefs({ ...prefs, size: next });
    announce(`Text size: ${sizeStep(next).name}, ${sizePercent(next)}%`);
  };

  // Tapping the font already shown still saves it as a pick when none was made, so it then holds on
  // every surface (picking Inter on the grid also brings Inter to the Timeline).
  const pickFont = (font: TypeFont) => {
    if (font === prefs.font) return;
    setTypePrefs({ ...prefs, font });
    announce(`Font: ${FONT_NAMES[font]}`);
  };

  // Applies at once to the whole app and saves on this device; the sheet stays open.
  const pickLook = (next: Look) => {
    if (next === look) return;
    setLook(next);
    announce(`Look: ${LOOK_NAMES[next]}`);
  };

  const atMin = prefs.size <= MIN_SIZE;
  const atMax = prefs.size >= MAX_SIZE;

  return (
    <div className="tc-float" ref={rootRef} data-open={open ? '' : undefined}>
      {/* Always mounted so it can grow and shrink; closed it is hidden, inert and aria-hidden (not focusable or read, and not found as a second dialog). */}
      <div ref={sheetRef} id={sheetId} className="tc-sheet" role="dialog" aria-label="Text" aria-hidden={!open} inert={!open}>
        <div className="tc-fonts tc-looks" role="group" aria-label="Look">
          {LOOKS.map((option) => (
            <button key={option} type="button" className="tc-fo tc-lk" data-look-opt={option} aria-pressed={look === option} onClick={() => pickLook(option)}>
              <span className="tc-lk-sw" aria-hidden="true" />
              {LOOK_NAMES[option]}
            </button>
          ))}
        </div>
        <div className="tc-fonts" role="group" aria-label="Font">
          {FONTS.map((font) => (
            <button key={font} type="button" className="tc-fo" data-font={font} aria-pressed={shown === font} onClick={() => pickFont(font)}>
              {FONT_NAMES[font]}
            </button>
          ))}
        </div>
        <div className="tc-size" role="group" aria-label="Runsheet text size">
          <button type="button" aria-label="Smaller text" aria-disabled={atMin} onClick={() => resize(-1)}>
            <span className="tc-a-s" aria-hidden="true">
              A
            </span>
            <span className="tc-sign" aria-hidden="true">
              −
            </span>
          </button>
          <span className="tc-size-n">{sizePercent(prefs.size)}%</span>
          <button type="button" aria-label="Larger text" aria-disabled={atMax} onClick={() => resize(1)}>
            <span className="tc-a-l" aria-hidden="true">
              A
            </span>
            <span className="tc-sign" aria-hidden="true">
              +
            </span>
          </button>
        </div>
      </div>
      <button ref={buttonRef} type="button" className="tc-aa" aria-label="Text font and size" aria-expanded={open} aria-controls={sheetId} onClick={toggle}>
        <span className="tc-aa-a" aria-hidden="true">
          Aa
        </span>
        <span className="tc-aa-x" aria-hidden="true">
          <XMarkIcon className="v3-ic" strokeWidth={2} />
        </span>
      </button>
      {/* Announced for screen readers; the sheet itself shows the size and font. */}
      <span className="tc-size-say v3-vh" role="status" aria-live="polite" data-on={say.on ? '' : undefined}>
        {say.text}
      </span>
    </div>
  );
}
