'use client';

import { useEffect, useState } from 'react';
import { htmlToPlainText } from '@/lib/richText';
import { parseMinutes, titleToStored } from './values';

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

/** What a minutes box shows while typing: free text, replaced when the duration changes from outside. */
export function useMinutesDraft(minutes: number): [string, (text: string) => void] {
  const [draft, setDraft] = useState(String(minutes));
  useEffect(() => {
    setDraft((current) => (parseMinutes(current) === minutes ? current : String(minutes)));
  }, [minutes]);
  return [draft, setDraft];
}
