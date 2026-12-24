/**
 * Server-side logging seam.
 *
 * Before this module, server logging was a cross-cutting concern implemented
 * four different ways: an ungated per-request `console.log` in the Rock fetch
 * hot path, three hand-rolled `const DEBUG = (...) => console.*` helpers in
 * individual server actions, and one correctly-gated `logCacheDebug` in the
 * object cache. This generalizes that last (correct) pattern into one place.
 *
 * `serverLog(namespace)` returns a small logger whose `debug` output is gated
 * behind the `ROCK_DEBUG` env flag (mirroring `ROCK_CACHE_DEBUG`), while `warn`
 * and `error` always emit — problems must surface regardless of verbosity.
 *
 * `server-only` guarantees a build error if this is ever pulled into client
 * code; it reaches client-imported `'use server'` actions safely because Next
 * strips server modules at the RPC boundary.
 */
import 'server-only';

import { ROCK_DEBUG } from '@/constants/server';

type LogFn = (...args: unknown[]) => void;

export interface ServerLogger {
  /** Verbose, developer-facing tracing. Emitted only when `ROCK_DEBUG=true`. */
  debug: LogFn;
  /** Recoverable anomalies (e.g. an ignored idempotent 404). Always emitted. */
  warn: LogFn;
  /** Genuine failures. Always emitted. */
  error: LogFn;
}

/** Create a namespaced logger. The namespace is rendered as a `[ns]` prefix. */
export function serverLog(namespace: string): ServerLogger {
  const tag = `[${namespace}]`;
  return {
    debug: (...args) => {
      if (ROCK_DEBUG) console.debug(tag, ...args);
    },
    warn: (...args) => console.warn(tag, ...args),
    error: (...args) => console.error(tag, ...args),
  };
}

/** Params whose values are OData or a load flag. Only their quoted literals are hidden. */
function isODataParam(key: string): boolean {
  return key.startsWith('$') || key === 'loadAttributes';
}

/** Param names are short identifiers. Anything else, such as a fragment split by a raw `&`, is hidden. */
const PARAM_KEY = /^[\w$.-]+$/;

/** How many layers of percent-encoding are decoded. Deeper layers are hidden. */
const MAX_DECODE_PASSES = 3;

/**
 * Percent-decodes `+` and `%XX` escapes, repeating for layered encoding.
 * Returns null when the text cannot be decoded in full, or decodes to a control
 * character that could forge a log line.
 */
function decodeFully(text: string): string | null {
  let decoded = text.replace(/\+/g, ' ');
  for (let pass = 0; /%[\da-f]{2}/i.test(decoded); pass++) {
    if (pass === MAX_DECODE_PASSES) return null;
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      return null;
    }
  }
  return /\p{Cc}/u.test(decoded) ? null : decoded;
}

/**
 * Replaces each OData string literal with `'***'`. Inside a literal, `''` is an
 * escaped apostrophe. Broken quoting hides the rest of the value: an odd number of
 * apostrophes, or a literal that does not close before `,`, `)`, a space or the end.
 */
function redactLiterals(text: string): string {
  if ((text.split("'").length - 1) % 2 === 1) return '***';
  let out = '';
  let from = 0;
  let open = text.indexOf("'");
  while (open !== -1) {
    let close = open + 1;
    while (close < text.length && !(text[close] === "'" && text[close + 1] !== "'")) {
      close += text[close] === "'" ? 2 : 1;
    }
    out += `${text.slice(from, open)}'***'`;
    const after = text.charAt(close + 1);
    if (after !== '' && !' ,)'.includes(after)) return out;
    from = close + 1;
    open = text.indexOf("'", from);
  }
  return out + text.slice(from);
}

function redactPath(path: string): string {
  const decoded = decodeFully(path);
  return decoded === null ? '***' : redactLiterals(decoded);
}

function redactParam(param: string): string {
  const eq = param.indexOf('=');
  const key = decodeFully(eq === -1 ? param : param.slice(0, eq));
  if (key === null || !PARAM_KEY.test(key)) return '***';
  if (!isODataParam(key)) return `${key}=***`;
  const value = decodeFully(eq === -1 ? '' : param.slice(eq + 1));
  return `${key}=${value === null ? '***' : redactLiterals(value)}`;
}

/**
 * Redact a Rock URL before it is logged, so searched text never reaches the logs.
 * The request stays diagnosable: the path, field names, operators and unquoted
 * values such as numeric ids (`PersonId eq 12345`) are kept, and so are `$select`,
 * `$orderby`, `$top` and `loadAttributes`.
 *
 * - In `$` params and `loadAttributes`, each OData string literal becomes `'***'`:
 *   `/People?$filter=substringof('Jane',LastName)` is logged as `…substringof('***',LastName)`.
 * - Any other param value becomes `***`, so a new param is safe by default.
 *
 * Takes the percent-encoded URL that rockFetch sends, and hand-written forms. It
 * never throws. A part that cannot be decoded in full is hidden.
 */
export function redactRockUrl(url: string): string {
  const cut = url.indexOf('?');
  if (cut === -1) return redactPath(url);
  const params = url.slice(cut + 1).split('&').filter(Boolean).map(redactParam);
  return `${redactPath(url.slice(0, cut))}?${params.join('&')}`;
}

/** Truncate a long string for logging, appending an elision marker. */
export function truncateForLog(value: string, max = 500): string {
  return value.length > max ? `${value.slice(0, max)}… [${value.length} chars]` : value;
}
