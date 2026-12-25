/** Issue 520 design prototype flags, read from the address. Mock only. */
export function p520() {
  if (typeof window === 'undefined') return { away: true, back: false, names: true };
  const q = new URLSearchParams(window.location.search);
  return { away: q.get('scroll') !== 'today', back: q.get('back') === '1', names: q.get('names') !== '0' };
}
