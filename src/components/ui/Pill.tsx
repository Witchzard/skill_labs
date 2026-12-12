import React from 'react';

interface PillButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  children: React.ReactNode;
}

export function Pill({
  active = false,
  className = '',
  children,
  type = 'button',
  ...rest
}: PillButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 type-label transition-[background-color,border-color] duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-45 disabled:cursor-not-allowed ${
        active
          ? 'bg-canvas text-ink border border-ink'
          : 'bg-surface-cool text-ink border border-transparent hover:border-border-light hover:bg-surface-muted'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function StaticPill({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-surface-cool text-ink-secondary px-3 py-1 type-body-small font-medium whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}
