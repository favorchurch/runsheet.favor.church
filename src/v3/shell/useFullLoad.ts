'use client';

import { useEffect, useRef } from 'react';
import { noteLoad, whenTurnSettled } from '@/v3/offline/deviceTurn';
import { loadAgain } from './loadAgain';

/** Loads the app again, once at each address, while `due`: the only way on for a document that has ended. */
export function useFullLoad(due: boolean, address: string): void {
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!due || asked.current === address) return;
    return whenTurnSettled((turn) => {
      asked.current = address;
      noteLoad(turn);
      loadAgain();
    });
  }, [due, address]);
}
