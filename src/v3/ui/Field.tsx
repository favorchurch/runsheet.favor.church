'use client';

import { ExclamationCircleIcon, MinusIcon, PlusIcon } from '@heroicons/react/24/outline';
import {
  useEffect,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cx } from './cx';

interface FieldFrameProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Shown under the field; also sets aria-invalid and a 2px danger border. */
  error?: ReactNode;
  /** Field-level sync note such as "Saving" or "On this device only". */
  status?: ReactNode;
  className?: string;
}

function useFieldIds(error: ReactNode, describedBy?: string, ownId?: string) {
  const generated = useId();
  const id = ownId ?? generated;
  const errorId = `${id}-err`;
  return {
    id,
    errorId,
    describedBy: cx(describedBy, error ? errorId : undefined) || undefined,
  };
}

function Frame({
  id,
  errorId,
  label,
  hint,
  error,
  status,
  className,
  children,
}: FieldFrameProps & { id: string; errorId: string; children: ReactNode }) {
  return (
    <div className={cx('v3-field', className)}>
      <label className="v3-lab" htmlFor={id}>
        <span>{label}</span>
        {status ?? (hint ? <span className="v3-hint">{hint}</span> : null)}
      </label>
      {children}
      {error ? (
        <p className="v3-err" id={errorId}>
          <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export type TextFieldProps = FieldFrameProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>;

export function TextField({ label, hint, error, status, className, ...input }: TextFieldProps) {
  const ids = useFieldIds(error, input['aria-describedby'], input.id);
  return (
    <Frame {...ids} label={label} hint={hint} error={error} status={status} className={className}>
      <input
        {...input}
        id={ids.id}
        className="v3-inp"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
      />
    </Frame>
  );
}

export type TextAreaProps = FieldFrameProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>;

export function TextArea({ label, hint, error, status, className, ...input }: TextAreaProps) {
  const ids = useFieldIds(error, input['aria-describedby'], input.id);
  return (
    <Frame {...ids} label={label} hint={hint} error={error} status={status} className={className}>
      <textarea
        {...input}
        id={ids.id}
        className="v3-inp"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
      />
    </Frame>
  );
}

export type SelectProps = FieldFrameProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> & { children: ReactNode };

export function Select({ label, hint, error, status, className, children, ...input }: SelectProps) {
  const ids = useFieldIds(error, input['aria-describedby'], input.id);
  return (
    <Frame {...ids} label={label} hint={hint} error={error} status={status} className={className}>
      <select
        {...input}
        id={ids.id}
        className="v3-inp"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
      >
        {children}
      </select>
    </Frame>
  );
}

/** Duration stepper with direct entry. Buttons carry accessible names. */
export function Stepper({
  label,
  value,
  onChange,
  min = 0,
  step = 1,
  unit = 'min',
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
  unit?: string;
}) {
  const id = useId();
  // Typing is free-form; the value is parsed and clamped on blur or Enter.
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = /^\d+$/.test(draft.trim()) ? Math.max(min, Number(draft.trim())) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <div className="v3-field">
      <label className="v3-lab" htmlFor={id}>
        {label}
      </label>
      <div className="v3-stepper">
        <button
          type="button"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        >
          <MinusIcon aria-hidden="true" className="v3-ic" />
        </button>
        <input
          id={id}
          inputMode="numeric"
          aria-describedby={`${id}-unit`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              // Commit first; an implicit form submit would read the stale value.
              event.preventDefault();
              commit();
            }
          }}
        />
        <button type="button" aria-label={`Increase ${label.toLowerCase()}`} onClick={() => onChange(value + step)}>
          <PlusIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      <span id={`${id}-unit`} className="v3-vh">
        {unit}
      </span>
    </div>
  );
}
