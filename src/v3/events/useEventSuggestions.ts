'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import type {
  listEventSuggestions,
  resolveEventSuggestion,
  ResolveEventSuggestionResult,
} from '@/server-actions/eventSuggestions';
import type { Notify } from './notify';

/** The server actions the review panel calls. Passed in, so V3 fixtures and tests can supply fakes. */
export interface EventSuggestionActions {
  listEventSuggestions: typeof listEventSuggestions;
  resolveEventSuggestion: typeof resolveEventSuggestion;
}

export const RESOLVE_FAILED = 'Could not update this suggestion. Please try again.';

function byDateThenCreated(a: EventSuggestion, b: EventSuggestion): number {
  return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
}

function firstSessionId(result: ResolveEventSuggestionResult): number | null {
  const created = result.sessions?.find((s) => typeof s.id === 'number')?.id;
  return created ?? result.suggestion?.createdRunsheetIds[0] ?? null;
}

/**
 * Pending event suggestions for the campuses this editor may review, with accept and dismiss. The
 * classic EventSuggestionsPanel and the V3 panel render it; behaviour lives only here.
 */
export function useEventSuggestions({
  campuses,
  onAccepted,
  actions,
  notify,
}: {
  campuses: RunsheetCampusCode[];
  onAccepted?: (channelId: number) => void;
  actions: EventSuggestionActions;
  notify?: Notify;
}) {
  const [suggestions, setSuggestions] = useState<EventSuggestion[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const loadIdRef = useRef(0);
  const campusKey = campuses.join(',');
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    const list = campusKey ? (campusKey.split(',') as RunsheetCampusCode[]) : [];
    const results = await Promise.all(
      list.map((campus) => actionsRef.current.listEventSuggestions({ campus }).catch(() => null)),
    );
    if (!mountedRef.current || loadIdRef.current !== loadId) return;
    // A campus whose list failed is simply left out.
    setSuggestions(results.flatMap((r) => (r?.success ? r.suggestions : [])).sort(byDateThenCreated));
    setRowErrors({});
  }, [campusKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = (id: string) => setSuggestions((prev) => prev.filter((s) => s.id !== id));
  const setRowError = (id: string, message: string) => setRowErrors((prev) => ({ ...prev, [id]: message }));

  const resolve = async (suggestion: EventSuggestion, action: 'accept' | 'dismiss') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(suggestion.id);
    setRowErrors((prev) => {
      const { [suggestion.id]: _cleared, ...rest } = prev;
      return rest;
    });
    try {
      const result = await actionsRef.current.resolveEventSuggestion({ id: suggestion.id, action });
      if (!mountedRef.current) return;

      if (result.success) {
        remove(suggestion.id);
        if (action === 'dismiss') {
          notify?.success(`Dismissed "${suggestion.title}".`);
          return;
        }
        notify?.success(
          result.alreadyResolved ? `"${suggestion.title}" was already accepted.` : `Created runsheets for "${suggestion.title}".`,
        );
        const channelId = firstSessionId(result);
        if (channelId != null) onAccepted?.(channelId);
        return;
      }

      const message = result.error || RESOLVE_FAILED;
      if (result.alreadyResolved || result.suggestion?.status === 'dismissed') {
        // No longer reviewable here: drop it and pick up any newer pending one.
        remove(suggestion.id);
        notify?.error(message);
        void load();
      } else {
        setRowError(suggestion.id, message);
      }
    } catch {
      if (mountedRef.current) setRowError(suggestion.id, RESOLVE_FAILED);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  };

  return { suggestions, busyId, rowErrors, resolve };
}

/** A suggestion date as words when it is an ISO date, else as stored. */
export function suggestionDate(date: string, format: (iso: string) => string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? format(date) : date;
}
