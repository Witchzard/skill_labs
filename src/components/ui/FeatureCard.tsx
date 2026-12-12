import React from 'react';

interface FeatureCardProps {
  title?: string;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}

export function FeatureCard({
  title,
  subtitle,
  className = '',
  children,
}: FeatureCardProps) {
  return (
    <section className={`bg-canvas rounded-xl p-7 sm:p-10 ${className}`}>
      {(title || subtitle) && (
        <header className="mb-5">
          {title && <h2 className="type-card-headline text-ink">{title}</h2>}
          {subtitle && <p className="type-body text-ink-tertiary mt-2">{subtitle}</p>}
        </header>
      )}
      {children}
    </section>
  );
}
