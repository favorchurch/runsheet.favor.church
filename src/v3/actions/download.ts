/** Bytes of a base64 string. */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Delay before revoking, so iOS Safari has started the download first. */
const REVOKE_DELAY_MS = 1000;

/** The last path segment of a file name, so a server-supplied name cannot steer where the browser saves. */
export function safeFilename(name: string, fallback: string): string {
  const last = name.split(/[\\/]/).pop()?.trim();
  return last || fallback;
}

/** Saves a PDF the server returned as base64. */
export function savePdf(filename: string, base64: string): void {
  const blob = new Blob([base64ToBytes(base64) as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFilename(filename, 'runsheet.pdf');
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
