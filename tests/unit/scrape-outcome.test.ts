import { describe, expect, it, vi } from 'vitest';
import type { DetailCapture } from '@immoradar/contracts';
import { ScrapeRunContext } from '@immoradar/scraper-core';
import { BlockedPageError } from '../../apps/worker-scraper/src/page-errors.js';
import { CliScrapeOutcome, ingestCliDetail } from '../../scripts/scrape-outcome.js';

const failedCapture: DetailCapture<unknown> = {
  sourceCode: 'wohnnet',
  detailUrl: 'https://example.test/123',
  canonicalUrl: 'https://example.test/123',
  extractedAt: '2026-12-29T14:00:00Z',
  payload: { titleRaw: null },
  parserVersion: 2,
  extractionStatus: 'parse_failed',
  availabilityStatus: 'unknown',
};

describe('CLI scrape outcomes', () => {
  it('does not recover source health on empty discovery or a later challenge', () => {
    const run = new ScrapeRunContext(1, 'remax');
    const empty = new CliScrapeOutcome(run);
    expect(empty.finish(0)).toBe('failed');
    expect(empty.cause?.errorCode).toBe('no_items');

    const outcome = new CliScrapeOutcome(run);
    run.incrementMetric('listingsDiscovered', 2);
    outcome.recordFailure(new BlockedPageError());
    expect(outcome.blocked).toBe(true);
    expect(outcome.finish(1)).toBe('failed');
    expect(run.getMetrics()).toMatchObject({ captchaCount: 1, http4xx: 0 });
  });

  it('keeps failed captures for audit but never reports them as ingested or parsed', async () => {
    const ingestDetailCapture = vi.fn().mockResolvedValue({ normalization: { listingId: 0 } });
    const pipeline = { ingestDetailCapture };
    await expect(ingestCliDetail(pipeline, { ...failedCapture }, 200, 1, 2)).rejects.toThrow(
      /failed to extract/i,
    );
    await expect(ingestCliDetail(null, { ...failedCapture }, 200, 1, 2)).rejects.toThrow(
      /failed to extract/i,
    );
    const blocked = { ...failedCapture, availabilityStatus: 'blocked' } as const;
    await expect(ingestCliDetail(pipeline, blocked, 404, 1, 2)).rejects.toThrow(BlockedPageError);
    expect(ingestDetailCapture).toHaveBeenCalledWith(
      expect.objectContaining({ responseStatus: 404, availabilityStatus: 'blocked' }),
      1,
      2,
    );
  });

  it('applies a 410 to the requested listing even if the body recommends another', async () => {
    const ingestDetailCapture = vi.fn().mockResolvedValue({ normalization: { listingId: 42 } });
    const result = await ingestCliDetail(
      { ingestDetailCapture },
      { ...failedCapture, extractionStatus: 'captured', sourceListingKeyCandidate: 'wohnnet:777' },
      410,
      1,
      2,
      '123',
    );
    expect(ingestDetailCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        responseStatus: 410,
        availabilityStatus: 'not_found',
        extractionStatus: 'not_found',
        sourceListingKeyCandidate: 'wohnnet:123',
        externalId: '123',
      }),
      1,
      2,
    );
    expect(result?.normalization.listingId).toBe(42);
  });

  it('keeps a 404 without a discovery ID as raw evidence only', async () => {
    const ingestDetailCapture = vi.fn().mockResolvedValue({ normalization: { listingId: 0 } });
    await expect(
      ingestCliDetail({ ingestDetailCapture }, { ...failedCapture }, 404, 1, 2),
    ).rejects.toThrow(/failed to extract/i);
    expect(ingestDetailCapture).toHaveBeenCalledWith(
      expect.objectContaining({ extractionStatus: 'parse_failed', availabilityStatus: 'unknown' }),
      1,
      2,
    );
  });
});
