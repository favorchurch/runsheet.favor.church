'use client';

/* Design mock for issue 521 (Gold Stamp prototype). Not the build. */
import { useEffect, useRef, useState } from 'react';
import { Button, Dialog } from '@/v3/ui';
import { LOOKS, LOOK_NAMES, type Look } from '@/v3/type-controls/look';
import { MAX_SIZE, MIN_SIZE, sizeStep, stepSize } from '@/v3/type-controls/prefs';
import { setLook, useLook } from '@/v3/type-controls/useLook';
import { setTypePrefs, useTypePrefs } from '@/v3/type-controls/useTypePrefs';

/** Set on this device when the welcome closes, however it closes. */
export const WELCOME_KEY = 'runsheet.welcome.v1';

function seen(): boolean | null {
  try {
    return window.localStorage.getItem(WELCOME_KEY) !== null;
  } catch {
    return null; // storage blocked: "once" cannot be kept, so it never shows
  }
}

const pct = (size: number) => Math.round(sizeStep(size).scale * 100);

function Preview({ look }: { look: Look }) {
  return (
    <span className="wl-pv" data-pv={look} aria-hidden="true">
      <span className="wl-pv-nav">
        <i />
        <b>MNL 9AM</b>
      </span>
      <span className="wl-pv-row wl-pv-past">
        <em>9:00</em>
        <b>Countdown</b>
      </span>
      <span className="wl-pv-row">
        <em>9:05</em>
        <b>Worship</b>
      </span>
      <span className="wl-pv-row">
        <em>9:25</em>
        <b>Welcome</b>
      </span>
    </span>
  );
}

/**
 * hold: the page is a runsheet, or a service is running. The welcome waits for the next calm page.
 * variant b: no Done button (the alternative).
 */
export function Welcome({ hold, variant = 'a' }: { hold: boolean; variant?: 'a' | 'b' }) {
  const look = useLook();
  const prefs = useTypePrefs();
  const [open, setOpen] = useState(false);
  const [say, setSay] = useState('');
  const checked = useRef<HTMLButtonElement | null>(null);

  // Decided once, on arrival at the page, after hydration: never on the server, never mid-task.
  useEffect(() => {
    if (hold || seen() !== false) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    setOpen(true);
  }, [hold]);

  const close = () => {
    try {
      window.localStorage.setItem(WELCOME_KEY, '1');
    } catch {
      // nothing to keep
    }
    setOpen(false);
  };

  const pickLook = (next: Look) => {
    if (next === look) return;
    setLook(next);
    setSay('Look: ' + LOOK_NAMES[next]);
  };
  const resize = (direction: -1 | 1) => {
    const next = stepSize(prefs.size, direction);
    if (next === null) return;
    setTypePrefs({ ...prefs, size: next });
    setSay('Text size: ' + sizeStep(next).name + ', ' + pct(next) + '%');
  };
  // One tab stop for the two looks; arrows move and choose, as radios do.
  const onLookKey = (event: React.KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = look === 'green' ? 'classic' : 'green';
    pickLook(next);
    (event.currentTarget.querySelector('[data-look-opt="' + next + '"]') as HTMLElement | null)?.focus();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Look and text size"
      initialFocusRef={checked}
      footer={variant === 'a' ? <Button variant="primary" onClick={close}>Done</Button> : undefined}
    >
      <div className="wl" data-size={prefs.size}>
        <div className="wl-looks" role="radiogroup" aria-label="Look" onKeyDown={onLookKey}>
          {LOOKS.map((option) => (
            <button
              key={option}
              ref={look === option ? checked : undefined}
              type="button"
              role="radio"
              aria-checked={look === option}
              tabIndex={look === option ? 0 : -1}
              className="wl-look"
              data-look-opt={option}
              onClick={() => pickLook(option)}
            >
              <Preview look={option} />
              <span className="wl-nm">
                <span className="wl-ck" aria-hidden="true" />
                {LOOK_NAMES[option]}
              </span>
            </button>
          ))}
        </div>
        <div className="wl-size">
          <p className="wl-sample" aria-hidden="true" style={{ ['--wl-k' as string]: sizeStep(prefs.size).scale }}>
            <em>9:05AM</em>
            <b>Worship</b>
            <span>20 min</span>
          </p>
          <div className="tc-size" role="group" aria-label="Runsheet text size">
            <button type="button" aria-label="Smaller text" aria-disabled={prefs.size <= MIN_SIZE} onClick={() => resize(-1)}>
              <span className="tc-a-s" aria-hidden="true">A</span>
              <span className="tc-sign" aria-hidden="true">−</span>
            </button>
            <span className="tc-size-n">{pct(prefs.size)}%</span>
            <button type="button" aria-label="Larger text" aria-disabled={prefs.size >= MAX_SIZE} onClick={() => resize(1)}>
              <span className="tc-a-l" aria-hidden="true">A</span>
              <span className="tc-sign" aria-hidden="true">+</span>
            </button>
          </div>
        </div>
        <p className="wl-note">Change these any time with the Aa button on a runsheet.</p>
        <span className="wl-sr" role="status">{say}</span>
      </div>
    </Dialog>
  );
}
