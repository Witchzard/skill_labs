export interface SeverityToken {
  label: string;
  dotColor: string;
  borderColor: string;
  textColor: string;
  chartColor: string;
}

export const SEVERITY_TOKENS: Record<'CRITICAL' | 'ERROR' | 'WARN' | 'INFO' | 'UNKNOWN', SeverityToken> = {
  CRITICAL: {
    label: 'Critical',
    dotColor: '#B91C1C',
    borderColor: '#B91C1C',
    textColor: '#991B1B',
    chartColor: '#B91C1C',
  },
  ERROR: {
    label: 'Error',
    dotColor: '#C2410C',
    borderColor: '#C2410C',
    textColor: '#9A3412',
    chartColor: '#C2410C',
  },
  WARN: {
    label: 'Warning',
    dotColor: '#A16207',
    borderColor: '#A16207',
    textColor: '#854D0E',
    chartColor: '#A16207',
  },
  INFO: {
    label: 'Info',
    dotColor: '#1D4ED8',
    borderColor: '#1D4ED8',
    textColor: '#1E40AF',
    chartColor: '#1D4ED8',
  },
  UNKNOWN: {
    label: 'Unknown',
    dotColor: '#6B6B6B',
    borderColor: '#6B6B6B',
    textColor: '#242424',
    chartColor: '#6B6B6B',
  },
};

export function resolveSeverityToken(raw: string | undefined | null): SeverityToken {
  const upper = (raw || 'INFO').trim().toUpperCase();
  if (upper === 'CRITICAL' || upper === 'FATAL') return SEVERITY_TOKENS.CRITICAL;
  if (upper === 'ERROR' || upper === 'HIGH') return SEVERITY_TOKENS.ERROR;
  if (upper === 'WARN' || upper === 'WARNING' || upper === 'MEDIUM') return SEVERITY_TOKENS.WARN;
  if (upper === 'INFO' || upper === 'LOW' || upper === 'DEBUG') return SEVERITY_TOKENS.INFO;
  return SEVERITY_TOKENS.UNKNOWN;
}
