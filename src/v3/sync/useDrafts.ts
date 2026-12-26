'use client';

import { useEffect, useState } from 'react';
import { htmlToPlainText } from '@/lib/richText';
import { durationInputText, sameDuration } from '@/lib/v3/plan/duration';
import { minutesToStored, parseMinutes, titleToStored } from './values';

/**
 * What a title box shows while typing. The stored title is trimmed when read back, so the draft
 * keeps what was typed (a trailing space included); a different title from outside (Use theirs,
 * a reload) replaces it.
 */
export function useTitleDraft(titleText: string): [string, (text: string) => void] {
  const [draft, setDraft] = useState(titleText);
  useEffect(() => {
    setDraft((current) => (htmlToPlainText(titleToStored(current)) === titleText ? current : titleText));
  }, [titleText]);
  return [draft, setDraft];
}

export interface MinutesInput {
  /** What the box shows: free text, replaced when the duration changes from outside. */
  draft: string;
  /** The draft is not minutes (or minutes:seconds) from 0 to a day. */
  invalid: boolean;
  /** The person typed (or stepped to) this text: shown as is, and put in the draft as minutes or as typed. */
  type: (text: string) => void;
  blur: () => void;
}

/**
 * The editor stepper's duration box, "3" or "3:17". `onChange` receives the stored value: minutes, or the text as
 * typed while it is invalid. An invalid box stays as typed until it is fixed, so that Save can go to it. `raw` is
 * the invalid text the runsheet's draft already holds.
 */
export function useMinutesInput(minutes: number, onChange: (value: string) => void, raw?: string): MinutesInput {
  const [draft, setDraft] = useState(raw ?? durationInputText(minutes));
  useEffect(() => {
    setDraft((current) => {
      const typed = parseMinutes(current);
      if (typed === null) return current;
      return sameDuration(typed, minutes) ? current : durationInputText(minutes);
    });
  }, [minutes]);
  const invalid = parseMinutes(draft) === null;

  return {
    draft,
    invalid,
    type: (text) => {
      setDraft(text);
      onChange(minutesToStored(text));
    },
    blur: () => {
      if (!invalid) setDraft(durationInputText(minutes));
    },
  };
}
