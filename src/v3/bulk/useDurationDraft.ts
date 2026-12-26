'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { durationInputText, durationToStored } from '@/lib/v3/plan/duration';
import { draftMatches, durationStoredFor, parseDuration } from './cells';

export interface DurationDraft {
  /** What the box shows: free text, replaced when the duration changes from outside. */
  draft: string;
  /** The draft is not 2, 2:30 or 1:02:30. */
  invalid: boolean;
  /** The person typed this text: shown as is, and saved as minutes or kept as invalid. */
  type: (text: string) => void;
  /** Leaving the box puts back the last good duration, on screen and in the save. */
  blur: () => void;
}

/**
 * The grid's Duration box (A5). Like the editor's, but it also takes "1:02:30". `onChange` receives the stored
 * value: minutes, or the text as typed while it is invalid, which the save engine keeps and does not send.
 *
 * With `keep` (a draft, runsheet 542) an invalid box stays as typed until it is fixed, so that Save can go to it.
 * `keep.raw` is the invalid text the draft already holds.
 */
export function useDurationDraft(minutes: number, onChange: (value: string) => void, keep?: { raw?: string }): DurationDraft {
  const [draft, setDraft] = useState(keep?.raw ?? durationInputText(minutes));
  const raw = keep?.raw;
  useEffect(() => {
    setDraft((current) => raw ?? (draftMatches(current, minutes) ? current : durationInputText(minutes)));
  }, [minutes, raw]);
  const invalid = parseDuration(draft) === null;
  const keeping = keep !== undefined;

  const latest = useRef({ invalid, minutes, onChange, keeping });
  latest.current = { invalid, minutes, onChange, keeping };
  const revert = useCallback(() => {
    const now = latest.current;
    if (now.invalid && !now.keeping) now.onChange(durationToStored(now.minutes));
  }, []);
  // The box going away (Timeline, a removed row) puts the last good duration back too.
  useEffect(() => revert, [revert]);

  return {
    draft,
    invalid,
    type: (text) => {
      setDraft(text);
      onChange(durationStoredFor(text));
    },
    blur: () => {
      if (keeping && invalid) return;
      revert();
      setDraft(durationInputText(minutes));
    },
  };
}
