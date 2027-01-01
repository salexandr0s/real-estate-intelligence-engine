import { describe, expect, it, vi } from 'vitest';
import { IngestRawListing } from '../../packages/ingestion/src/ingest-raw.ts';

describe('IngestRawListing lifecycle metadata', () => {
  it.each([
    [404, true],
    [200, false],
    [null, false],
  ] as const)('not_found at HTTP %s, deleted=%s', async (responseStatus, isDeletedAtSource) => {
    const upsertRawSnapshot = vi.fn().mockResolvedValue({ id: 42, isNew: true });

    const ingestor = new IngestRawListing({
      upsertRawSnapshot,
      updateScrapeRunMetrics: vi.fn(async () => {}),
      computeContentHash: vi.fn(() => 'a'.repeat(64)),
    });

    await ingestor.ingest(
      {
        sourceCode: 'immoscout24',
        sourceListingKeyCandidate: 'immoscout24:abc123',
        externalId: 'abc123',
        canonicalUrl: 'https://example.com/expose/abc123',
        detailUrl: 'https://example.com/expose/abc123',
        extractedAt: new Date().toISOString(),
        payload: { titleRaw: null },
        parserVersion: 2,
        extractionStatus: 'parse_failed',
        availabilityStatus: 'not_found',
        responseStatus,
      },
      7,
      99,
    );

    expect(upsertRawSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        extractionStatus: isDeletedAtSource ? 'not_found' : 'parse_failed',
        isDeletedAtSource,
        meta: {
          availabilityStatus: 'not_found',
          lifecycleEvidenceSource: 'adapter.detectAvailability',
        },
      }),
    );
  });
});
