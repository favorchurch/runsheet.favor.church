/** The letter a key press stands for. A layout without Latin letters (Cyrillic, Greek) reports the key's place instead. */
function letterOf(event: { key: string; code?: string }): string {
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  const place = /^Key([A-Z])$/.exec(event.code ?? '');
  return place ? place[1].toLowerCase() : key;
}

/** The history shortcut a key press stands for: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y (B4). */
export function historyShortcut(event: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const letter = letterOf(event);
  if (letter === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (letter === 'y' && !event.shiftKey) return 'redo';
  return null;
}

/**
 * Whether a key press at `target` is for the table: nothing focused, or focus in the grid or the workspace bar.
 * Another field (a search box, a dialog, the link field of an open cell) keeps its own undo, and nothing behind a modal
 * dialog is for the table. Only the grid's own cell fields (`data-bk-field`) are text fields the table takes keys from.
 */
export function isTableTarget(target: EventTarget | null): boolean {
  if (document.querySelector('[aria-modal="true"]')) return false;
  const el = target as Element | null;
  if (!el || !('closest' in el)) return true;
  if (el === document.body || el === document.documentElement) return true;
  if (el.matches('input, textarea, select') && !el.matches('[data-bk-field]')) return false;
  return Boolean(el.closest('.v3-bk, .v3-wsbar, [data-v3-shared-bar]'));
}
