import React from 'react';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  children: React.ReactNode;
}

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

export function PrimaryButton({
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full bg-ink-secondary text-canvas px-5 py-2.5 type-body-small font-medium transition-[background-color,opacity] duration-150 hover:bg-action-hover disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${focusRing} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export function SecondaryButton({
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full bg-canvas text-ink border border-border px-5 py-2.5 type-body-small font-medium transition-[background-color,opacity] duration-150 hover:bg-surface-cool disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${focusRing} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export function DangerButton({
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full bg-canvas text-[#991B1B] border border-[#B91C1C] px-5 py-2.5 type-body-small font-medium transition-[background-color,opacity] duration-150 hover:bg-[#FEF2F2] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${focusRing} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export function TertiaryLink({
  className = '',
  children,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`inline-flex items-center gap-1.5 type-body-small font-medium text-action hover:text-action-hover underline-offset-4 hover:underline transition-colors duration-150 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${focusRing} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
