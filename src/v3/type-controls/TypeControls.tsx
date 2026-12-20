'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { FONT_NAMES, fontInEffect, sizeStep, stepSize, MAX_SIZE, MIN_SIZE, type TypeFont, type TypeSurface } from './prefs';
import { applyStoredTypePrefs, setTypePrefs, useTypePrefs } from './useTypePrefs';

const SAY_MS = 1500;
const FONTS: readonly TypeFont[] = ['inter', 'favor'];

/**
 * One round "Aa" button, bottom right (issue 322; Rico's mobile prototype, Dec 2026). It opens a small
 * Text sheet with Font (Inter or Favorvetica) and Size (A-, the size's name, A+). They change only the
 * Runsheet content (Timeline rows, the grid body and the compare table), on this device, for every
 * role. Each change is also announced for screen readers. Render it right after the View button.
 * `surface` says what is on screen, so with no font picked the pressed Font button is the font that
 * surface shows by default (Favorvetica on the Timeline, Inter in the grid and compare table).
 */
export function TypeControls({ surface = 'timeline' }: { surface?: TypeSurface }) {
  const prefs = useTypePrefs();
  const shown = fontInEffect(prefs, surface);
  const [open, setOpen] = useState(false);
  // The announcement keeps its last words while it fades out.
  const [say, setSay] = useState<{ text: string; on: boolean }>({ text: '', on: false });
  const timer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetId = useId();

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The boot script runs only on a full page load: entering a V3 screen by client navigation from a
  // classic page applies the saved choice here.
  // It reads storage, never the hydration default, so nothing flashes back to Default.
  useEffect(() => applyStoredTypePrefs(), []);

  // Escape or a press outside closes the sheet. Focus moves in on open: to the chosen font.
  useEffect(() => {
    if (!open) return;
    sheetRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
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

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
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
    announce(`Text size: ${sizeStep(next).name}`);
  };

  // Tapping the font already shown still saves it as a pick when none was made, so it then holds on
  // every surface (picking Inter on the grid also brings Inter to the Timeline).
  const pickFont = (font: TypeFont) => {
    if (font === prefs.font) return;
    setTypePrefs({ ...prefs, font });
    announce(`Font: ${FONT_NAMES[font]}`);
  };

  const atMin = prefs.size <= MIN_SIZE;
  const atMax = prefs.size >= MAX_SIZE;

  return (
    <div className="tc-float" ref={rootRef}>
      {open ? (
        <div ref={sheetRef} id={sheetId} className="tc-sheet" role="dialog" aria-label="Text">
          <div className="tc-sheet-h">
            <b>Text</b>
            <button type="button" className="tc-done" onClick={close}>
              Done
            </button>
          </div>
          <p className="tc-sheet-l">Font</p>
          <div className="tc-fonts" role="group" aria-label="Font">
            {FONTS.map((font) => (
              <button key={font} type="button" className="tc-fo" data-font={font} aria-pressed={shown === font} onClick={() => pickFont(font)}>
                {FONT_NAMES[font]}
              </button>
            ))}
          </div>
          <p className="tc-sheet-l">Size</p>
          <div className="tc-size" role="group" aria-label="Runsheet text size">
            <button type="button" aria-label="Smaller text" aria-disabled={atMin} onClick={() => resize(-1)}>
              <span className="tc-a-s" aria-hidden="true">
                A
              </span>
              <span className="tc-sign" aria-hidden="true">
                −
              </span>
            </button>
            <span className="tc-size-n">{sizeStep(prefs.size).name}</span>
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
      ) : null}
      <button
        ref={buttonRef}
        type="button"
        className="tc-aa"
        aria-label="Text font and size"
        aria-expanded={open}
        aria-controls={open ? sheetId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        Aa
      </button>
      {/* Announced for screen readers; the sheet itself shows the size and font. */}
      <span className="tc-size-say v3-vh" role="status" aria-live="polite" data-on={say.on ? '' : undefined}>
        {say.text}
      </span>
    </div>
  );
}
