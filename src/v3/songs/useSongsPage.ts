'use client';

import { useEffect, useRef, useState } from 'react';
import type { SongRefusal, SongsPageAnswer } from '@/lib/v3/songs/types';

/** A change of the text in Find is asked this long after the last key, so typing asks a few times a second at most. */
export const FIND_WAIT_MS = 300;

export type SongsPageRead = Extract<SongsPageAnswer, { ok: true }>;

/** A page as the server gave it. */
interface Read {
  ok: true;
  page: number;
}

interface Got<A> {
  /** The requests this answers: the one sent, and the same one for the page the server gave. */
  keys: string[];
  /** With which access it was read. */
  access: string;
  /** How many saves had been made when it was asked for. */
  round: number;
  answer: A;
}

const keyOf = (access: string, round: number, query: object) => JSON.stringify([access, round, query]);

/**
 * The page of the list that is wanted. The last one read stays while the next is on its way, when that failed,
 * and without a connection. Only the answer to what is wanted now is taken, so a late one never replaces a newer
 * one. A read with another access than the last answer's that fails keeps nothing of it.
 */
export function useSongsPage<Q extends { find?: string }, A extends Read>(
  load: (query: Q) => Promise<A | SongRefusal>,
  /** Null until it is known what to ask for. */
  query: Q | null,
  access: string,
  round: number,
  online: boolean,
) {
  const wanted = query ? keyOf(access, round, query) : null;
  const [got, setGot] = useState<Got<A>>();
  /** `refusal` is null when the call itself failed. */
  const [failed, setFailed] = useState<{ key: string; refusal: SongRefusal | null }>();
  const [attempt, setAttempt] = useState(0);
  /** The request on its way: React strict mode's second run of the effect takes the same promise. */
  const asked = useRef<{ key: string; answer: Promise<A | SongRefusal> } | null>(null);
  /** The text in Find of the last request. */
  const sentFind = useRef<string | undefined>(undefined);

  const held = wanted !== null && got !== undefined && got.keys.includes(wanted);
  /** Without a connection what is on screen stays, and nothing is asked. */
  const waits = !online && got !== undefined;

  useEffect(() => {
    if (!query || wanted === null || held) {
      asked.current = null;
      return;
    }
    if (waits) return;
    setFailed(undefined);
    let live = true;
    const ask = () => {
      if (asked.current?.key !== wanted) asked.current = { key: wanted, answer: load(query) };
      sentFind.current = query.find;
      const mine = asked.current;
      const take = (value: A | SongRefusal | null) => {
        if (!value?.ok && asked.current === mine) asked.current = null;
        if (!live) return;
        if (value?.ok) {
          setGot({ keys: [wanted, keyOf(access, round, { ...query, page: value.page })], access, round, answer: value });
        } else {
          setFailed({ key: wanted, refusal: value });
          setGot((was) => (was?.access === access ? was : undefined));
        }
      };
      mine.answer.then(take, () => take(null));
    };
    const typed = sentFind.current !== undefined && sentFind.current !== query.find;
    const timer = typed ? window.setTimeout(ask, FIND_WAIT_MS) : undefined;
    if (!typed) ask();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `wanted` says all of the query, and the loader's identity is not a reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, held, waits, attempt]);

  const failure = !held && failed?.key === wanted ? failed : undefined;
  return {
    got,
    /** What is on screen is the answer to what is wanted. */
    held,
    loading: wanted !== null && !held && !waits && !failure,
    failure,
    retry: () => {
      setFailed(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
