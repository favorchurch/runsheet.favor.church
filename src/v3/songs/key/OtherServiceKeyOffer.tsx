'use client';

import { useRef, useState } from 'react';
import { cx } from '@/v3/ui';
import { joinSongKeys, normalizeSongKeys, splitSongKeys } from './model';

export interface OtherServiceKeyTarget {
  channelId: number;
  /** Compact time label, e.g. "4PM". */
  time: string;
  itemId: number;
  songItemId: number;
  /** The key the other service currently holds (stored or typed in title; '' if empty). */
  currentKeys: string;
}

export type OtherServiceKeyResult =
  | { ok: true }
  | { ok: false; error: string };

export interface OtherServiceKeyOfferProps {
  /** The other same-day services that have the same song and songKeysEnabled. */
  targets: readonly OtherServiceKeyTarget[];
  /** The key value that was just set in this service. */
  keys: string;
  /** Sends the key to the target service through its own save, access check, and lock. */
  onApply: (target: OtherServiceKeyTarget, keys: string) => Promise<OtherServiceKeyResult>;
  disabled?: boolean;
  className?: string;
}

interface TargetState {
  keys: string;
  appliedFrom: string;
  status: 'saving' | 'saved' | 'failed';
  error?: string;
}

function samePitch(a: string, b: string): boolean {
  return joinSongKeys(normalizeSongKeys(splitSongKeys(a))) === joinSongKeys(normalizeSongKeys(splitSongKeys(b)));
}

/**
 * Small "Also set for 4PM" control shown after a key is set when another service
 * on the same day has the same song. Nothing changes there without a tap.
 */
export function OtherServiceKeyOffer({
  targets,
  keys,
  onApply,
  disabled = false,
  className,
}: OtherServiceKeyOfferProps) {
  const [states, setStates] = useState<Record<number, TargetState>>({});
  const requestSeqRef = useRef<Record<number, number>>({});

  const isSavedForCurrent = (target: OtherServiceKeyTarget, state: TargetState | undefined) => {
    if (!state || state.status !== 'saved' || !samePitch(state.keys, keys)) return false;
    return samePitch(target.currentKeys, keys) || samePitch(target.currentKeys, state.appliedFrom);
  };

  const visible = targets.filter((target) => {
    const state = states[target.channelId];
    const saving = state?.status === 'saving';
    const failedForCurrent = state?.status === 'failed' && samePitch(state.keys, keys);
    return !samePitch(target.currentKeys, keys) || isSavedForCurrent(target, state) || saving || failedForCurrent;
  });
  if (visible.length === 0) return null;

  const apply = async (target: OtherServiceKeyTarget) => {
    const reqKey = keys;
    const prev = states[target.channelId];
    if (disabled || prev?.status === 'saving') return;
    const appliedFrom = target.currentKeys;
    const seq = (requestSeqRef.current[target.channelId] ?? 0) + 1;
    requestSeqRef.current[target.channelId] = seq;
    setStates((all) => ({ ...all, [target.channelId]: { keys: reqKey, appliedFrom, status: 'saving' } }));
    try {
      const result = await onApply(target, reqKey);
      if (requestSeqRef.current[target.channelId] !== seq) return;
      setStates((all) => ({
        ...all,
        [target.channelId]: result.ok
          ? { keys: reqKey, appliedFrom, status: 'saved' }
          : { keys: reqKey, appliedFrom, status: 'failed', error: result.error },
      }));
    } catch (error) {
      if (requestSeqRef.current[target.channelId] !== seq) return;
      setStates((all) => ({
        ...all,
        [target.channelId]: {
          keys: reqKey,
          appliedFrom,
          status: 'failed',
          error: error instanceof Error ? error.message : `Could not save key for ${target.time}.`,
        },
      }));
    }
  };

  return (
    <span className={cx('v3-sk-offers', className)} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {visible.map((target) => {
        const state = states[target.channelId];
        const saved = isSavedForCurrent(target, state);
        const saving = state?.status === 'saving';
        const failed = state?.status === 'failed' && samePitch(state.keys, keys);
        if (saved) {
          return (
            <span key={target.channelId} className="v3-sk-offer-done" role="status">
              Set for {target.time}
            </span>
          );
        }
        const label =
          target.currentKeys && !samePitch(target.currentKeys, keys)
            ? `Also set for ${target.time}, now ${target.currentKeys}`
            : `Also set for ${target.time}`;
        return (
          <span key={target.channelId} className="v3-sk-offer-item">
            <button
              type="button"
              className="v3-sk-offer"
              disabled={disabled || saving}
              onClick={() => void apply(target)}
            >
              {saving ? `Setting for ${target.time}…` : label}
            </button>
            {failed ? (
              <span className="v3-sk-offer-err" role="alert">
                {state.error || `Could not save for ${target.time}.`}
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}
