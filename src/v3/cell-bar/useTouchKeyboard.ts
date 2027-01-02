'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { TOUCH_KEYBOARD_QUERY, keyboardInset, keyboardOpen } from './state';

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(TOUCH_KEYBOARD_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True under 900 or on a touch screen, where typing in a cell brings up the on-screen keyboard. */
export function useTouchKeyboard(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(TOUCH_KEYBOARD_QUERY).matches,
    () => false,
  );
}

function subscribeView(onChange: () => void): () => void {
  const vv = window.visualViewport;
  vv?.addEventListener('resize', onChange);
  window.addEventListener('resize', onChange);
  return () => {
    vv?.removeEventListener('resize', onChange);
    window.removeEventListener('resize', onChange);
  };
}

/** True while the on-screen keyboard of a touch keyboard device is up, whatever has the focus. */
export function useKeyboardOpen(): boolean {
  const touch = useTouchKeyboard();
  const open = useSyncExternalStore(
    subscribeView,
    () => keyboardOpen(window),
    () => false,
  );
  return touch && open;
}

/** The keyboard's height over the layout viewport while `active`, kept current from the visual viewport. */
export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (!active) {
      setInset(0);
      return;
    }
    const vv = window.visualViewport;
    const read = () => setInset(keyboardInset(window));
    read();
    vv?.addEventListener('resize', read);
    vv?.addEventListener('scroll', read);
    window.addEventListener('resize', read);
    return () => {
      vv?.removeEventListener('resize', read);
      vv?.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
    };
  }, [active]);
  return inset;
}
