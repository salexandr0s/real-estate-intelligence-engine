import { describe, expect, it } from 'vitest';
import {
  assertSearchResponse,
  canaryBrowserProfile,
  canRetrySearch,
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

describe('canary browser profile', () => {
  it('uses the real Chromium defaults for Der Standard on every runner', () => {
    expect(canaryBrowserProfile('derstandard')).toEqual({});
  });

  it.each(['willhaben', 'immoscout24', 'wohnnet', 'findmyhome'])(
    'keeps the existing browser settings for %s',
    (sourceCode) => {
      const profile = canaryBrowserProfile(sourceCode);
      expect(profile.userAgent).toBeTruthy();
      expect(profile.viewport?.width).toBeGreaterThan(0);
    },
  );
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
