'use client';

import { forwardRef, useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'outline' | 'quiet' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner and the busy label, and blocks activation (SPEC section 7: "spinner + label"). */
  busy?: boolean;
  busyLabel?: ReactNode;
  /** Why the button is disabled. Shown next to it and linked with aria-describedby. */
  disabledReason?: ReactNode;
  icon?: ReactNode;
  wide?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'v3-btn-primary',
  outline: '',
  quiet: 'v3-btn-quiet',
  danger: 'v3-btn-danger',
};

/**
 * Primary (ink fill), outline, quiet (link-style) and danger buttons with the SPEC section 7 states:
 * hover and pressed come from CSS, disabled renders its reason nearby, busy keeps focus but ignores
 * activation.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'outline',
    busy = false,
    busyLabel,
    disabledReason,
    icon,
    wide = false,
    disabled,
    className,
    children,
    onClick,
    type = 'button',
    ...rest
  },
  ref,
) {
  const reasonId = useId();
  const showReason = Boolean(disabled && disabledReason);
  const describedBy = cx(rest['aria-describedby'], showReason && reasonId) || undefined;

  const button = (
    <button
      {...rest}
      ref={ref}
      type={type}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      aria-describedby={describedBy}
      className={cx('v3-btn', VARIANT_CLASS[variant], wide && 'v3-btn-wide', className)}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {busy ? <Spinner /> : icon}
      {busy ? (busyLabel ?? children) : children}
    </button>
  );

  if (!showReason) return button;
  return (
    <span className={cx('v3-btn-group', wide && 'v3-btn-wide')}>
      {button}
      <span id={reasonId} className="v3-reason">
        {disabledReason}
      </span>
    </span>
  );
});

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'icon' | 'variant'> {
  /** Accessible name. Required: close, back, more and stepper icons have no visible label. */
  label: string;
  icon: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, className, title, ...rest },
  ref,
) {
  return (
    <Button
      {...rest}
      ref={ref}
      aria-label={label}
      title={title ?? label}
      className={cx('v3-btn-icon', className)}
      icon={icon}
    />
  );
});
