import { describe, expect, it } from 'vitest';
import {
  assertDiagnosticSourceEnabled,
  diagnosticSourceEnabled,
} from '../../scripts/diagnostic-sources.js';

describe('standalone live diagnostics', () => {
  it('omits disabled and unknown sources from bulk captures', () => {
    const codes = ['remax', 'wohnnet', 'openimmo', 'unknown'];
    expect(codes.filter(diagnosticSourceEnabled)).toEqual(['wohnnet']);
  });

  it.each(['remax', 'openimmo', 'unknown'])('refuses a direct request for %s', (code) => {
    expect(() => assertDiagnosticSourceEnabled(code)).toThrow(`disabled for ${code}`);
  });

  it.each(['willhaben', 'immoscout24', 'wohnnet', 'derstandard', 'findmyhome'])(
    'allows the %s canary',
    (code) => {
      expect(() => assertDiagnosticSourceEnabled(code)).not.toThrow();
    },
  );
});
