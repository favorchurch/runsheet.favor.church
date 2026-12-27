import 'server-only';

import { assertCallerMayWrite } from '@/auth0-hooks/server/callerSession';
import { ROCK_API_KEY, ROCK_API_URL } from '@/constants/server';

/**
 * Returns the Rock site root by stripping `/api` (and any trailing slash).
 */
export function getRockRootUrl(): string {
  return ROCK_API_URL.replace(/\/api\/?$/, '');
}

export const ROCK_CONTENT_TIMEOUT_MS = 15000;

function formatNetworkErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as any).message === 'string' && (error as any).message) {
    return (error as any).message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unknown error';
}

/**
 * Uploads a PDF as a permanent Rock BinaryFile with `POST {ROCK_API}/BinaryFiles/Upload`.
 *
 * Why not `FileUploader.ashx`: since Rock 18.8 a content-folder upload there needs a
 * Rock-minted SecurityGrantToken that an API key cannot obtain, so every call answered 403.
 * `BinaryFiles/Upload` is a normal REST action: it authorizes the key's person against the
 * BinaryFileType (Edit) and stores the file as permanent (`IsTemporary = false`).
 *
 * Rock answers 201 with the new BinaryFile Id as plain text, so a second read resolves its
 * Guid, the identifier the stored note path and `GetFile.ashx` use. Throws a sanitized error
 * on any failure (no API token, no raw upstream body).
 */
export async function uploadRockBinaryFile(
  binaryFileTypeGuid: string,
  file: Blob | File | Buffer,
  filename?: string,
): Promise<{ id: number; guid: string }> {
  assertCallerMayWrite({ method: 'POST', path: '/BinaryFiles/Upload' });
  const apiUrl = ROCK_API_URL.replace(/\/+$/, '');

  const formData = new FormData();
  const resolvedName = filename || (file as any).name || 'file.pdf';
  if (Buffer.isBuffer(file)) {
    const arrayBuffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    formData.append('file', new Blob([arrayBuffer], { type: 'application/pdf' }), resolvedName);
  } else {
    formData.append('file', file as Blob, resolvedName);
  }

  let response: Response;
  try {
    response = await fetch(`${apiUrl}/BinaryFiles/Upload?binaryFileTypeGuid=${encodeURIComponent(binaryFileTypeGuid)}`, {
      method: 'POST',
      headers: { 'Authorization-Token': ROCK_API_KEY },
      body: formData,
      signal: AbortSignal.timeout(ROCK_CONTENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Rock upload network error: ${formatNetworkErrorMessage(error)}`);
  }

  if (!response.ok) {
    // Sanitized error: never leak ROCK_API_KEY or raw response body
    throw new Error(`Rock upload failed with status ${response.status}: ${response.statusText || 'Upload error'}`);
  }

  const id = Number((await response.text().catch(() => '')).trim().replace(/^"|"$/g, ''));
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Rock upload failed: response missing BinaryFile id');
  }

  let lookup: Response;
  try {
    lookup = await fetch(`${apiUrl}/BinaryFiles?${new URLSearchParams({ $filter: `Id eq ${id}`, $select: 'Guid' })}`, {
      method: 'GET',
      headers: { 'Authorization-Token': ROCK_API_KEY, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(ROCK_CONTENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Rock upload network error: ${formatNetworkErrorMessage(error)}`);
  }
  if (!lookup.ok) {
    throw new Error(`Rock upload failed with status ${lookup.status}: ${lookup.statusText || 'Lookup error'}`);
  }

  let rows: any;
  try {
    rows = await lookup.json();
  } catch {
    throw new Error('Rock upload failed: invalid JSON response from server');
  }
  const guid = Array.isArray(rows) ? rows[0]?.Guid : undefined;
  if (typeof guid !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guid)) {
    throw new Error('Rock upload failed: response missing BinaryFile guid');
  }

  return { id, guid: guid.toLowerCase() };
}

/**
 * Fetches a BinaryFile through `{ROCK_ROOT}/GetFile.ashx?guid=`. GetFile does not read the
 * Authorization-Token header, so the BinaryFileType must not require view security; the
 * unguessable file Guid, only ever handed out by this app to runsheet editors, is the secret.
 */
export async function fetchRockBinaryFile(guid: string): Promise<Response> {
  const url = `${getRockRootUrl()}/GetFile.ashx?guid=${encodeURIComponent(guid)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(ROCK_CONTENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Rock fetch network error: ${formatNetworkErrorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`Rock fetch failed with status ${response.status}: ${response.statusText || 'Fetch error'}`);
  }

  // Rock answers some failures with a 200 HTML error page; never relay one as a PDF.
  if (!/^application\/pdf\b/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Rock fetch failed: response is not a PDF');
  }

  return response;
}

/**
 * Encodes a relative note path for `{ROCK_ROOT}/Content/<encoded path>`.
 */
export function buildRockContentUrl(path: string): string {
  const rootUrl = getRockRootUrl();
  const cleanPath = path.replace(/^\/+/, '');
  const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
  return `${rootUrl}/Content/${encodedPath}`;
}

/**
 * Fetches `{ROCK_ROOT}/Content/<encoded path>` from Rock.
 * Throws a sanitized error on non-2xx.
 */
export async function fetchRockContent(path: string): Promise<Response> {
  const url = buildRockContentUrl(path);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization-Token': ROCK_API_KEY,
      },
      signal: AbortSignal.timeout(ROCK_CONTENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Rock fetch network error: ${formatNetworkErrorMessage(error)}`);
  }

  if (!response.ok) {
    throw new Error(`Rock fetch failed with status ${response.status}: ${response.statusText || 'Fetch error'}`);
  }

  return response;
}

/**
 * Fetches `{ROCK_ROOT}/Content/<encoded path>` and returns the body ReadableStream.
 */
export async function fetchRockContentStream(path: string): Promise<ReadableStream<Uint8Array> | null> {
  const response = await fetchRockContent(path);
  return response.body;
}
