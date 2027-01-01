import type { RequestPlan } from '@immoradar/contracts';
import { HttpStatusError, type CaptureNavigation } from '@immoradar/scraper-core';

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

/** A timeout waiting for the DOM must not hide a refusal already received in the headers. */
export function navigationError(error: unknown, status: number | null, url: string): unknown {
  if (status !== null && status >= 400 && !(error instanceof HttpStatusError)) {
    return new HttpStatusError(status, url);
  }
  return error;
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
