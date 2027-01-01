import { describe, expect, it } from 'vitest';
import { classifyScraperError } from '@immoradar/scraper-core';
import {
  assertSearchResponse,
  canRetrySearch,
  navigationError,
  reportedListingCount,
} from '../../scripts/canary-navigation.js';

describe('canary search results', () => {
  const search = { selectorFound: false, finalUrl: 'https://example.test/search' };

  it.each([null, 202, 204, 301, 401, 403, 404, 410, 429, 503])(
    'rejects status %s before the search parser runs',
    (status) => {
      expect(() => assertSearchResponse({ ...search, status })).toThrow();
    },
  );

  it('distinguishes an unanswered search from empty and populated results', () => {
    expect(reportedListingCount({ listPages: 0, listingsFound: 0 })).toBeNull();
    expect(() => assertSearchResponse({ ...search, status: 200 })).not.toThrow();
    expect(reportedListingCount({ listPages: 1, listingsFound: 0 })).toBe(0);
    expect(reportedListingCount({ listPages: 2, listingsFound: 35 })).toBe(35);
  });
});

const timeout = {
  plan: { url: 'https://example.test/search' },
  phase: 'list',
  index: 1,
  attempt: 1,
  status: null,
  error: Object.assign(new Error('Navigation timed out'), { name: 'TimeoutError' }),
} as const;

describe('unanswered canary search', () => {
  it.each([403, 429, 503])('stops on HTTP %i even if the body times out', (status) => {
    const error = navigationError(timeout.error, status, timeout.plan.url);
    expect(error).toMatchObject({ statusCode: status });
    expect(classifyScraperError(error)).toBe('soft_anti_bot');
  });

  it.each([null, 200, 302])('preserves the timeout with status %s', (status) => {
    expect(navigationError(timeout.error, status, timeout.plan.url)).toBe(timeout.error);
  });

  it('allows one retry for an initial GET with no document response', () => {
    expect(canRetrySearch(timeout)).toBe(true);
    expect(canRetrySearch({ ...timeout, attempt: 2 })).toBe(false);
  });

  it.each([200, 202, 301, 403, 429, 503])('never repeats a request after HTTP %i', (status) => {
    expect(canRetrySearch({ ...timeout, status })).toBe(false);
  });

  it('excludes details, pagination, POSTs and other errors', () => {
    expect(canRetrySearch({ ...timeout, phase: 'detail' })).toBe(false);
    expect(canRetrySearch({ ...timeout, index: 2 })).toBe(false);
    expect(canRetrySearch({ ...timeout, plan: { ...timeout.plan, method: 'POST' } })).toBe(false);
    expect(canRetrySearch({ ...timeout, error: new Error('challenge') })).toBe(false);
  });
});
