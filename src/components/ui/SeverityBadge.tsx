import { resolveSeverityToken } from '../../styles/severity.ts';

interface SeverityBadgeProps {
  severity: string | undefined | null;
  compact?: boolean;
}

export function SeverityBadge({ severity, compact = false }: SeverityBadgeProps) {
  const token = resolveSeverityToken(severity);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-surface-cool border border-border-light whitespace-nowrap ${
        compact ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 type-body-small'
      }`}
      style={{ color: token.textColor }}
    >
      <span
        aria-hidden="true"
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: token.dotColor }}
      />
      <span className="font-medium">{token.label}</span>
    </span>
  );
}
