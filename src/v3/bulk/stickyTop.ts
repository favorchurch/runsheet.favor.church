/**
 * How much of the top of the table's scroller is covered once it is scrolled (issue 520): the notice strip, the
 * position bar and the column headings. Everything that keeps something clear of the top counts all of them.
 */
export function stickyTop(wrap: Element): number {
  return ['.v3-bk-strip', '.v3-bk-top', '.v3-bk-grid thead'].reduce((sum, part) => sum + (wrap.querySelector(part)?.getBoundingClientRect().height ?? 0), 0);
}

/** Where on the screen that cover ends: nothing kept clear of it goes higher. */
export function stickyBottom(wrap: Element): number {
  return wrap.getBoundingClientRect().top + stickyTop(wrap);
}
