import type { ReactNode } from 'react';

/** A 44px checkbox row (SPEC section 4 touch targets). The label is the accessible name. */
export function CheckRow({
  checked,
  onChange,
  disabled,
  children,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <label className="v3-act-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {children}
        {hint ? <span className="v3-act-check-hint">{hint}</span> : null}
      </span>
    </label>
  );
}
