import React from 'react';

const baseInputFocus =
  'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

export function Input({
  className = '',
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-full bg-surface-muted text-ink px-5 py-2.5 type-body-small placeholder:text-ink-tertiary border border-transparent focus:border-border transition-colors duration-150 disabled:opacity-55 ${baseInputFocus} ${className}`}
      {...rest}
    />
  );
}

export function Select({
  className = '',
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full rounded-full bg-surface-muted text-ink px-4 py-2.5 type-body-small border border-transparent focus:border-border transition-colors duration-150 disabled:opacity-55 ${baseInputFocus} ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-xl bg-surface-muted text-ink p-4 type-mono placeholder:text-ink-tertiary border border-transparent focus:border-border transition-colors duration-150 leading-relaxed disabled:opacity-55 ${baseInputFocus} ${className}`}
      {...rest}
    />
  );
}
