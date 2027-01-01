import type { RequestPlan } from '@immoradar/contracts';
import {
  HttpStatusError,
  PerDomainRateLimiter,
  pageNavigationDelay,
  pickRandomUserAgent,
  pickRandomViewport,
  type CaptureNavigation,
} from '@immoradar/scraper-core';
import type { BrowserContextOptions } from 'playwright';

/** Leave Chromium's platform, version and viewport intact for the Der Standard check. */
export function canaryBrowserProfile(sourceCode: string): BrowserContextOptions {
  if (sourceCode === 'derstandard') return {};
  return { viewport: pickRandomViewport(), userAgent: pickRandomUserAgent() };
}

/** Share one bucket across the search and all sampled details. */
export function createCanaryPacer(sourceCode: string): () => Promise<void> {
  // The bucket starts full. A single token prevents a burst of four Der Standard pages.
  const limiter = new PerDomainRateLimiter(sourceCode === 'derstandard' ? 1 : 12);
  return async () => {
    // Take the slot after jitter so a shorter delay cannot squeeze two requests together.
    await pageNavigationDelay();
    await limiter.waitForSlot(sourceCode);
  };
}

/** A missing detail can be meaningful, but an error page is never a search result. */
export function assertSearchResponse({ status, finalUrl }: CaptureNavigation): void {
  if (status === null) throw new Error('Network error loading the search document');
  if (status !== 200) throw new HttpStatusError(status, finalUrl);
}

export function reportedListingCount(counts: {
  listPages: number;
  listingsFound: number;
}): number | null {
  return counts.listPages > 0 ? counts.listingsFound : null;
}

interface NavigationFailure {
  plan: RequestPlan;
  phase: 'list' | 'detail';
  index: number;
  attempt: number;
  status: number | null;
  error: unknown;
}

/** A response of any kind rules out a second attempt, including a block or redirect. */
export function canRetrySearch(failure: NavigationFailure): boolean {
  const { plan, phase, index, attempt, status, error } = failure;
  return (
    phase === 'list' &&
    index === 1 &&
    attempt === 1 &&
    (plan.method ?? 'GET') === 'GET' &&
    status === null &&
    error instanceof Error &&
    error.name === 'TimeoutError'
  );
}
