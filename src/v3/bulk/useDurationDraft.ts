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
 */
export function useDurationDraft(minutes: number, onChange: (value: string) => void): DurationDraft {
  const [draft, setDraft] = useState(durationInputText(minutes));
  useEffect(() => {
    setDraft((current) => (draftMatches(current, minutes) ? current : durationInputText(minutes)));
  }, [minutes]);
  const invalid = parseDuration(draft) === null;

  const latest = useRef({ invalid, minutes, onChange });
  latest.current = { invalid, minutes, onChange };
  const revert = useCallback(() => {
    const now = latest.current;
    if (now.invalid) now.onChange(durationToStored(now.minutes));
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
      revert();
      setDraft(durationInputText(minutes));
    },
  };
}
