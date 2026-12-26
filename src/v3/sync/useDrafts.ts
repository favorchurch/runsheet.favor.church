'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { htmlToPlainText } from '@/lib/richText';
import { durationInputText, durationToStored, sameDuration } from '@/lib/v3/plan/duration';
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
  /** The person typed (or stepped to) this text: shown as is, and saved as minutes or kept as invalid. */
  type: (text: string) => void;
  blur: () => void;
}

/**
 * A duration box (editor stepper, grid cell), "3" or "3:17". `onChange` receives the stored value: minutes, or
 * the text as typed while it is invalid, which the save engine keeps and does not send. Leaving an
 * invalid box (blur, or the box going away: Escape, Done, Timeline / Bulk edit) puts back the last
 * good duration, on screen and in the save.
 *
 * With `keep` (a draft, runsheet 542) an invalid box stays as typed until it is fixed, so that Save can go to it.
 * `keep.raw` is the invalid text the draft already holds.
 */
export function useMinutesInput(minutes: number, onChange: (value: string) => void, keep?: { raw?: string }): MinutesInput {
  const [draft, setDraft] = useState(keep?.raw ?? durationInputText(minutes));
  const keeping = keep !== undefined;
  useEffect(() => {
    setDraft((current) => {
      const typed = parseMinutes(current);
      if (typed === null && keeping) return current;
      return typed !== null && sameDuration(typed, minutes) ? current : durationInputText(minutes);
    });
  }, [minutes, keeping]);
  const invalid = parseMinutes(draft) === null;

  const latest = useRef({ invalid, minutes, onChange, keeping });
  latest.current = { invalid, minutes, onChange, keeping };
  const revert = useCallback(() => {
    const now = latest.current;
    if (now.invalid && !now.keeping) now.onChange(durationToStored(now.minutes));
  }, []);
  useEffect(() => revert, [revert]);

  return {
    draft,
    invalid,
    type: (text) => {
      setDraft(text);
      onChange(minutesToStored(text));
    },
    blur: () => {
      if (keeping && invalid) return;
      revert();
      setDraft(durationInputText(minutes));
    },
  };
}
