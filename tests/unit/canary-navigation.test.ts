import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyScraperError } from '@immoradar/scraper-core';
import {
  assertSearchResponse,
  canaryBrowserProfile,
  canRetrySearch,
  createCanaryPacer,
  isPlannedDocument,
  navigationError,
  reportedListingCount,
} from '../../scripts/canary-navigation.js';

describe('canary pacing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function navigationTimes(sourceCode: string) {
    vi.useFakeTimers({ now: 0 });
    const wait = createCanaryPacer(sourceCode);
    const times: number[] = [];
    for (let i = 0; i < 4; i++) {
      const waiting = wait();
      await vi.runAllTimersAsync();
      await waiting;
      times.push(Date.now());
    }
    return times;
  }

  it('spaces the search and three Der Standard details a minute apart', async () => {
    const times = await navigationTimes('derstandard');
    for (let i = 1; i < times.length; i++) {
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(60_000);
    }
    expect(times[3]).toBeLessThan(190_000);
  });

  it('keeps ordinary two-to-seven-second delays for FindMyHome', async () => {
    const times = await navigationTimes('findmyhome');
    expect(times[3]).toBeGreaterThanOrEqual(8_000);
    expect(times[3]).toBeLessThanOrEqual(28_000);
  });
});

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

describe('Der Standard request budget', () => {
  const url = 'https://immobilien.derstandard.at/suche/wien/kaufen-wohnung';
  const document = {
    method: () => 'GET',
    url: () => url,
    isNavigationRequest: () => true,
    frame: () => ({ parentFrame: () => null }),
  };

  it('admits only the planned top-level GET', () => {
    expect(isPlannedDocument(document, url)).toBe(true);
    expect(isPlannedDocument(document, '')).toBe(false);
    expect(isPlannedDocument(document, url + '?page=2')).toBe(false);
    expect(isPlannedDocument({ ...document, method: () => 'POST' }, url)).toBe(false);
    expect(isPlannedDocument({ ...document, isNavigationRequest: () => false }, url)).toBe(false);
    const frame = () => ({ parentFrame: () => document.frame() });
    expect(isPlannedDocument({ ...document, frame }, url)).toBe(false);
  });
});

describe('canary browser profile', () => {
  it('reads Der Standard HTML without launching the client app or overriding browser identity', () => {
    expect(canaryBrowserProfile('derstandard')).toEqual({
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
  });

  it.each(['willhaben', 'immoscout24', 'wohnnet', 'findmyhome'])(
    'keeps the existing browser settings for %s',
    (sourceCode) => {
      const profile = canaryBrowserProfile(sourceCode);
      expect(profile.userAgent).toBeTruthy();
      expect(profile.viewport?.width).toBeGreaterThan(0);
      expect(profile.javaScriptEnabled).toBeUndefined();
      expect(profile.serviceWorkers).toBeUndefined();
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
