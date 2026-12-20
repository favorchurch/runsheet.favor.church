/** The history shortcut a key press stands for: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y (B4). */
export function historyShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}

/**
 * Whether a key press at `target` is for the table: nothing focused, or focus in the grid or the workspace bar.
 * Another field (a search box, a dialog) keeps its own undo.
 */
export function isTableTarget(target: EventTarget | null): boolean {
  const el = target as Element | null;
  if (!el || !('closest' in el)) return true;
  if (el === document.body || el === document.documentElement) return true;
  return Boolean(el.closest('.v3-bk, .v3-wsbar, [data-v3-shared-bar]'));
}
