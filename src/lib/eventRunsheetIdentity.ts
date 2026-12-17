import { createHash } from 'crypto';
import {
  buildEventSessionTitle,
  normalizeEventTitle,
  normalizeSessionTime,
  parseCampusLocalIsoDate,
  type BuildEventSessionTitleInput,
} from '@/lib/runsheetEvents';

/** Stable per-session identity; later slots let a renamed or moved channel keep its GUID. */
export function eventSessionGuid(input: BuildEventSessionTitleInput, attempt = 0): string {
  if (!Number.isSafeInteger(attempt) || attempt < 0) throw new Error('Invalid event identity attempt.');
  const title = buildEventSessionTitle(input);
  const date = parseCampusLocalIsoDate(input.date, input.campus);
  const time = normalizeSessionTime(input.time);
  if (!date || !time) throw new Error('Invalid event session identity.');

  const key = JSON.stringify(['runsheet-event-session-v1', input.campus, date, normalizeEventTitle(title, input.campus), time.signature, attempt]);
  const bytes = createHash('sha256').update(key, 'utf8').digest().subarray(0, 16);
  // RFC 9562 version 8 marks this as an application-defined name-based UUID.
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
