'use client';

import { useEffect, useRef, useState } from 'react';
import { MotionProvider, useMotion, type MotionPreference, NO_MOTION, TOKEN_NAMES, type MotionHandle, type TokenName } from '@/v3/motion';

const USED_FOR: Record<TokenName, string> = {
  spatialFast: 'Press and release, swipe release, row lift and settle, list reflow, popovers, tab indicator',
  spatial: 'Sheets, editor container, service open and close, entry into the app',
  spatialSlow: 'Sign-in screen leaving',
  effectsFast: 'Outgoing content, popover and toast fade',
  effects: 'Incoming content fade, scrims, text swaps',
  effectsSlow: 'Remote time change',
  exit: 'Sheets and side panels leaving',
};

const PAUSE_MS = 700;
const DIMMED = 0.15;

/** One sample block on a track. Only translate and opacity animate; the block loops so the token is easy to read. */
function TokenRow({ name }: { name: TokenName }) {
  const motion = useMotion();
  const token = motion.token(name);
  const track = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const [replays, setReplays] = useState(0);

  useEffect(() => {
    const trackEl = track.current;
    const blockEl = block.current;
    if (!trackEl || !blockEl) return;
    const distance = trackEl.clientWidth - blockEl.offsetWidth;
    let handle: MotionHandle = NO_MOTION;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let forward = true;

    const at = (x: number) => `${x}px 0`;
    const rest = (x: number, opacity: number) => {
      blockEl.style.translate = at(x);
      blockEl.style.opacity = String(opacity);
    };
    rest(0, 1);

    const play = () => {
      const from = forward ? 0 : distance;
      const to = forward ? distance : 0;
      if (name === 'exit') {
        // Leaves on exit, then returns on the spatial spring.
        if (forward) {
          handle = motion.animate(blockEl, [{ translate: at(0), opacity: 1 }, { translate: at(distance), opacity: 0 }], 'exit');
          rest(distance, 0);
        } else {
          handle = motion.animate(blockEl, [{ translate: at(distance), opacity: 0 }, { translate: at(0), opacity: 1 }], 'spatial');
          rest(0, 1);
        }
      } else if (TOKEN_KIND_EFFECTS.has(name)) {
        const opacityTo = forward ? DIMMED : 1;
        handle = motion.animate(blockEl, [{ opacity: forward ? 1 : DIMMED }, { opacity: opacityTo }], name);
        rest(0, opacityTo);
      } else {
        handle = motion.animate(blockEl, [{ translate: at(from) }, { translate: at(to) }], name);
        rest(to, 1);
      }
      forward = !forward;
      const wait = (token?.durationMs ?? 0) + PAUSE_MS;
      timer = setTimeout(play, wait);
    };
    timer = setTimeout(play, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      handle.cancel();
    };
  }, [motion, name, token, replays]);

  return (
    <li className="rounded-v3-surface bg-v3-surface p-v3-4 shadow-v3" data-token={name}>
      <div className="flex flex-wrap items-baseline justify-between gap-v3-2">
        <h2 className="text-v3-m font-bold">{name}</h2>
        <button type="button" className="min-h-v3-touch px-v3-3 text-v3-s font-bold text-v3-link underline" onClick={() => setReplays((n) => n + 1)}>
          Replay
        </button>
      </div>
      <p className="text-v3-s text-v3-muted" data-testid={`${name}-spec`}>
        {describe(name, token)}
      </p>
      <p className="text-v3-xs text-v3-muted">{USED_FOR[name]}</p>
      <div ref={track} className="mt-v3-3 h-v3-6 rounded-v3-control bg-v3-sunk">
        <div ref={block} className="h-v3-6 w-v3-6 rounded-v3-control bg-v3-accent" />
      </div>
    </li>
  );
}

const TOKEN_KIND_EFFECTS = new Set<TokenName>(['effectsFast', 'effects', 'effectsSlow']);

function describe(name: TokenName, token: ReturnType<ReturnType<typeof useMotion>['token']>): string {
  if (!token) return 'Reduced: no spatial motion, the block is at its end state at once.';
  if (!token.spring) return `${token.easing === 'linear' ? 'linear' : 'cubic-bezier(.3, 0, .8, .15)'}, ${token.durationMs} ms`;
  const profile = token.profile;
  const spring = `stiffness ${token.spring.stiffness}, damping ${token.spring.damping}`;
  if (!profile) return `${spring}, linear ${token.durationMs} ms`;
  const overshoot = profile.overshoot > 0.0005 ? `${(profile.overshoot * 100).toFixed(1)}%` : 'none';
  return `${spring}, 90% at ${profile.t90Ms} ms, settles ${profile.settleMs} ms, overshoot ${overshoot}`;
}

const PREFERENCES: { value: MotionPreference; label: string }[] = [
  { value: 'system', label: 'Follow system' },
  { value: 'expressive', label: 'Expressive' },
  { value: 'reduced', label: 'Reduced' },
];

/** Gallery fixture "motion-tokens" (SPEC 14.2): every token animating a sample block, in each mode. */
export function MotionTokensGallery() {
  const [preference, setPreference] = useState<MotionPreference>('expressive');
  const [running, setRunning] = useState(false);
  return (
    <MotionProvider preference={preference} serviceRunning={running}>
      <main id="main" className="mx-auto max-w-2xl p-v3-4">
        <h1 className="text-v3-xl font-bold">Motion tokens</h1>
        <fieldset className="mt-v3-3 flex flex-wrap gap-v3-4">
          <legend className="text-v3-s font-bold">Motion</legend>
          {PREFERENCES.map((option) => (
            <label key={option.value} className="flex min-h-v3-touch items-center gap-v3-2 text-v3-s">
              <input type="radio" name="motion-preference" checked={preference === option.value} onChange={() => setPreference(option.value)} />
              {option.label}
            </label>
          ))}
          <label className="flex min-h-v3-touch items-center gap-v3-2 text-v3-s">
            <input type="checkbox" checked={running} onChange={(event) => setRunning(event.target.checked)} />
            Running service (calm)
          </label>
        </fieldset>
        <ModeLine />
        <ul className="mt-v3-3 grid gap-v3-3">
          {TOKEN_NAMES.map((name) => (
            <TokenRow key={name} name={name} />
          ))}
        </ul>
      </main>
    </MotionProvider>
  );
}

function ModeLine() {
  const { mode } = useMotion();
  return (
    <p className="mt-v3-2 text-v3-s text-v3-muted" data-testid="motion-mode">
      Mode: {mode}
    </p>
  );
}
