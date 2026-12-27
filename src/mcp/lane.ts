import 'server-only';

/** `relay`: a sign-in token, checked by Rock. `app`: a key this app issued. Null: neither. */
export type Lane = 'relay' | 'app' | null;

/** Which lane a request's bearer belongs to, by its kind alone. It says nothing about whether the bearer is good. */
export function laneOf(request: Request): Lane {
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!bearer) return null;
  if (bearer.startsWith('favor_runsheet_')) return 'app';
  return /^[^.\s]+\.[^.\s]+\.[^.\s]+$/.test(bearer) ? 'relay' : null;
}
