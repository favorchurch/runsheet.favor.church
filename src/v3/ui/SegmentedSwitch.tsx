'use client';

import type { ReactNode, Ref } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

/** Segmented switch: selected option has the sunk fill, ink underline and bold (SPEC section 7). */
export function SegmentedSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
  selectedRef,
}: {
  label: string;
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Reaches the selected option, for a dialog that opens with focus on it. */
  selectedRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <div className="v3-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          ref={option.value === value ? selectedRef : undefined}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
