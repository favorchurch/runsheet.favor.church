'use client';

import { useState } from 'react';
import { cx } from '@/v3/ui';

export interface OtherServiceKeyTarget {
  channelId: number;
  /** Compact time label, e.g. "4PM". */
  time: string;
  itemId: number;
  songItemId: number;
  /** The stored key the other service currently holds ('' if empty). */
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
  const [states, setStates] = useState<Record<string, { status: 'saving' | 'saved' | 'failed'; error?: string }>>({});
  const stateKey = (channelId: number, value: string) => `${channelId}|${value}`;
  const visible = targets.filter((target) => target.currentKeys !== keys || states[stateKey(target.channelId, keys)]);
  if (visible.length === 0) return null;

  const apply = async (target: OtherServiceKeyTarget) => {
    const reqKey = keys;
    const entryKey = stateKey(target.channelId, reqKey);
    if (disabled || states[entryKey]?.status === 'saving') return;
    setStates((prev) => ({ ...prev, [entryKey]: { status: 'saving' } }));
    try {
      const result = await onApply(target, reqKey);
      setStates((prev) => ({
        ...prev,
        [entryKey]: result.ok ? { status: 'saved' } : { status: 'failed', error: result.error },
      }));
    } catch (error) {
      setStates((prev) => ({
        ...prev,
        [entryKey]: {
          status: 'failed',
          error: error instanceof Error ? error.message : `Could not save key for ${target.time}.`,
        },
      }));
    }
  };

  return (
    <span className={cx('v3-sk-offers', className)} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      {visible.map((target) => {
        const state = states[stateKey(target.channelId, keys)];
        if (state?.status === 'saved') {
          return (
            <span key={target.channelId} className="v3-sk-offer-done" role="status">
              Set for {target.time}
            </span>
          );
        }
        return (
          <span key={target.channelId} className="v3-sk-offer-item">
            <button
              type="button"
              className="v3-sk-offer"
              disabled={disabled || state?.status === 'saving'}
              onClick={() => void apply(target)}
            >
              {state?.status === 'saving' ? `Setting for ${target.time}…` : `Also set for ${target.time}`}
            </button>
            {state?.status === 'failed' ? (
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
