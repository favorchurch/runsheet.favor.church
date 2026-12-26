'use client';

import { useEffect, useState } from 'react';
import { durationInputText } from '@/lib/v3/plan/duration';
import { draftMatches, durationStoredFor, parseDuration } from './cells';

export interface DurationDraft {
  /** What the box shows: free text, replaced when the duration changes from outside. */
  draft: string;
  /** The draft is not 2, 2:30 or 1:02:30. */
  invalid: boolean;
  /** The person typed this text: shown as is, and put in the draft as minutes or as typed. */
  type: (text: string) => void;
  blur: () => void;
}

/**
 * The grid's Duration box (A5). Like the editor's, but it also takes "1:02:30". `onChange` receives the stored
 * value: minutes, or the text as typed while it is invalid. An invalid box stays as typed until it is fixed, so
 * that Save can go to it. `raw` is the invalid text the runsheet's draft already holds.
 */
export function useDurationDraft(minutes: number, onChange: (value: string) => void, raw?: string): DurationDraft {
  const [draft, setDraft] = useState(raw ?? durationInputText(minutes));
  useEffect(() => {
    setDraft((current) => raw ?? (draftMatches(current, minutes) ? current : durationInputText(minutes)));
  }, [minutes, raw]);
  const invalid = parseDuration(draft) === null;

  return {
    draft,
    invalid,
    type: (text) => {
      setDraft(text);
      onChange(durationStoredFor(text));
    },
    blur: () => {
      if (!invalid) setDraft(durationInputText(minutes));
    },
  };
}
