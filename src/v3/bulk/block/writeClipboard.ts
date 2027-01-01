/**
 * Puts both forms of a copy on the clipboard in one go. The browser's own copy event carries them without asking
 * for a permission; where that does not fire, the asynchronous clipboard does.
 */
export function writeClipboard({ text, html }: { text: string; html: string }): void {
  let written = false;
  const put = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData('text/html', html);
    event.preventDefault();
    event.stopImmediatePropagation();
    written = true;
  };
  document.addEventListener('copy', put, true);
  try {
    document.execCommand?.('copy');
  } finally {
    document.removeEventListener('copy', put, true);
  }
  if (written) return;
  const clipboard = navigator.clipboard;
  const plain = () => clipboard?.writeText?.(text)?.catch(() => undefined);
  if (clipboard?.write && typeof ClipboardItem === 'function') {
    const blob = (value: string, type: string) => new Blob([value], { type });
    clipboard.write([new ClipboardItem({ 'text/plain': blob(text, 'text/plain'), 'text/html': blob(html, 'text/html') })]).catch(plain);
  } else plain();
}
