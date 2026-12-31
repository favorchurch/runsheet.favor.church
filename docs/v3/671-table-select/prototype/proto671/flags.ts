/** Issue 671 design prototype flags, read from the address. Mock only. */
export interface P671 {
  /** The proposed design is on (base=1 shows the app as it is today). */
  on: boolean;
  /** A made-up on-screen keyboard of this height in px (kb=291), for pictures of a phone with the keyboard up. */
  kb: number;
}
export function p671(): P671 {
  if (typeof window === 'undefined') return { on: true, kb: 0 };
  const q = new URLSearchParams(window.location.search);
  return { on: q.get('base') !== '1', kb: Number(q.get('kb') || 0) };
}
