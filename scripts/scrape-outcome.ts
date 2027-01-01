import type {
  DetailCapture,
  ErrorClass,
  ScrapeRunCause,
  SourceRawListingBase,
} from '@immoradar/contracts';
import type { FullIngestionPipeline } from '@immoradar/ingestion';
import {
  classifyScraperError,
  HttpStatusError,
  type ScrapeRunContext,
} from '@immoradar/scraper-core';
import { BlockedPageError } from '../apps/worker-scraper/src/page-errors.js';

/** The three CLI crawlers run discovery and ingestion in the same scrape run. */
export class CliScrapeOutcome {
  failed = 0;
  cause?: ScrapeRunCause;

  constructor(private readonly run: ScrapeRunContext) {}

  get blocked(): boolean {
    return this.cause?.errorCode === 'soft_anti_bot';
  }

  recordFailure(err: unknown): ErrorClass {
    const errorCode = classifyScraperError(err);
    this.failed++;
    if (err instanceof HttpStatusError) {
      this.run.incrementMetric(err.statusCode >= 500 ? 'http5xx' : 'http4xx');
    }
    if (err instanceof BlockedPageError) this.run.incrementMetric('captchaCount');
    if (!this.cause || errorCode === 'soft_anti_bot') this.cause = { errorCode };
    return errorCode;
  }

  finish(ingested: number): 'succeeded' | 'partial' | 'failed' {
    if (!this.cause && !this.run.getMetrics().listingsDiscovered) {
      this.cause = { errorCode: 'no_items' };
      this.failed++;
    }
    // A partial run restores source health, even if a challenge stopped it.
    if (this.blocked || (this.failed > 0 && !ingested)) return 'failed';
    return this.failed ? 'partial' : 'succeeded';
  }
}

/** Persist the raw snapshot before reporting a block or parse failure. Pass null for a dry run. */
export async function ingestCliDetail(
  pipeline: Pick<FullIngestionPipeline, 'ingestDetailCapture'> | null,
  capture: DetailCapture<unknown>,
  status: number | null,
  sourceId: number,
  runId: number,
  discoveredId?: string,
) {
  capture.responseStatus = status;
  const blocked =
    capture.extractionStatus === 'blocked' || capture.availabilityStatus === 'blocked';
  if (!blocked && (status === 404 || status === 410)) {
    // Error pages can advertise another listing. Only the requested ID can be withdrawn.
    const id = discoveredId?.trim();
    if (id) {
      capture.externalId = id;
      capture.sourceListingKeyCandidate = `${capture.sourceCode}:${id}`;
      capture.extractionStatus = 'not_found';
      capture.availabilityStatus = 'not_found';
    } else {
      capture.extractionStatus = 'parse_failed';
      capture.availabilityStatus = 'unknown';
    }
  }

  const result = await pipeline?.ingestDetailCapture(
    capture as DetailCapture<SourceRawListingBase>,
    sourceId,
    runId,
  );
  if (blocked) throw new BlockedPageError();
  // A genuine status-only update can return an existing listing ID even without a parsed payload.
  if (
    result
      ? !result.normalization.listingId
      : capture.extractionStatus !== 'captured' || capture.availabilityStatus === 'not_found'
  ) {
    throw new Error('Failed to extract a usable listing');
  }
  return result;
}
