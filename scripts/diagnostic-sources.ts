import { DEFAULT_SOURCE_SEEDS } from '@immoradar/db';

// Standalone diagnostics run without a database, so use the same defaults as a fresh install.
export function diagnosticSourceEnabled(code: string): boolean {
  return DEFAULT_SOURCE_SEEDS.some(
    (source) => source.code === code && source.isActive && source.legalStatus !== 'disabled',
  );
}

export function assertDiagnosticSourceEnabled(code: string): void {
  if (!diagnosticSourceEnabled(code)) {
    throw new Error(`Live diagnostics are disabled for ${code}. Check access authorization first.`);
  }
}
