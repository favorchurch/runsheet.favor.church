'use client';

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { LiveAnswer } from '@/v3/shell/useLiveNavigation';
import { LOOKS, LOOK_NAMES, lookSaid, type Look } from '@/v3/type-controls/look';
import { sizeStep } from '@/v3/type-controls/prefs';
import { SizeControl } from '@/v3/type-controls/SizeControl';
import { setLook, useLook } from '@/v3/type-controls/useLook';
import { useTypePrefs } from '@/v3/type-controls/useTypePrefs';
import { Button, Dialog } from '@/v3/ui';
import { useWelcomeOpening } from './useWelcomeOpening';

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** A small drawing of a runsheet in one look's own colours, whichever look is on. */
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
 * The one-time welcome (issue 521): the look and the text size, saved on this device as the Aa sheet
 * saves them. `path` is the page and `live` what the shell knows about a running service; when it
 * opens is useWelcomeOpening's rule. Until then, and on the server, it renders nothing.
 */
export function Welcome({ path, live }: { path: string | null; live: LiveAnswer }) {
  const { open, close } = useWelcomeOpening(path, live);
  const look = useLook();
  const prefs = useTypePrefs();
  const [say, setSay] = useState('');
  const checked = useRef<HTMLButtonElement>(null);

  // The status is empty each time it opens.
  useEffect(() => {
    if (!open) setSay('');
  }, [open]);

  const pickLook = (next: Look) => {
    if (next === look) return;
    setLook(next);
    setSay(lookSaid(next));
  };

  // One tab stop for the looks; the arrows move and choose, as radios do.
  const onLookKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // With a modifier the arrows are the browser's (Back and Forward).
    if (!ARROWS.includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const next = LOOKS[(LOOKS.indexOf(look) + step + LOOKS.length) % LOOKS.length];
    pickLook(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-look-opt="${next}"]`)?.focus();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Look and text size"
      initialFocusRef={checked}
      footer={
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      }
    >
      <div className="wl">
        <div className="wl-looks" role="radiogroup" aria-label="Look" tabIndex={-1} onKeyDown={onLookKey}>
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
          {/* A Timeline line at the chosen size, in a box that keeps its height at every size. */}
          <p className="wl-sample" aria-hidden="true" style={{ '--wl-k': sizeStep(prefs.size).scale } as CSSProperties}>
            <em>9:05AM</em>
            <b>Worship</b>
            <span>20 min</span>
          </p>
          <SizeControl onSay={setSay} />
        </div>
        <p className="wl-note">Change these any time with the Aa button on a runsheet.</p>
        <span className="v3-vh" role="status" aria-live="polite">
          {say}
        </span>
      </div>
    </Dialog>
  );
}
