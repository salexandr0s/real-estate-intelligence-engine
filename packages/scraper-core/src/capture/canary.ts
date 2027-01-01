import type { DetailCapture } from '@immoradar/contracts';

/** Both canaries need a parsed detail for the listing they sampled. A selector is only a hint. */
export function assertCanaryDetail(
  capture: DetailCapture<unknown>,
  expectedKey: string | null,
  actualKey: string,
): void {
  if (capture.extractionStatus === 'blocked' || capture.availabilityStatus === 'blocked') {
    throw new Error('Blocked by a challenge page');
  }
  const status = capture.responseStatus;
  if (status != null && (status < 200 || status >= 300)) {
    throw new Error(`Failed to extract detail with HTTP ${status}`);
  }
  if (capture.extractionStatus !== 'captured' || capture.availabilityStatus === 'not_found') {
    throw new Error(
      `Failed to extract detail (${capture.extractionStatus}, ${capture.availabilityStatus})`,
    );
  }
  if (!actualKey || actualKey.endsWith(':') || (expectedKey != null && expectedKey !== actualKey)) {
    throw new Error('Validation failed for the detail listing key');
  }
}
