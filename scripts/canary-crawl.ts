#!/usr/bin/env npx tsx
/**
 * Canary crawl: a quick health check for one source adapter. Writes nothing to the database.
 *
 * Fetches up to --pages list pages, following each page's next-page plan, then up to 3 detail
 * pages spread over the listings found: the first, the last and one in between. For each list
 * page it prints the HTTP status, whether the plan's selector was found and how many listings the
 * parser found. For each detail page it prints the status, the selector, the key from the list
 * page against the key derived from the detail page, the extraction status, the availability, the
 * title, the price, a developer project's from-price when the parser kept one, the area, rooms,
 * postcode and district, and whether the page gave coordinates. Exits 0 when at least 80% of the
 * detail pages were captured, 1 otherwise.
 *
 * Usage:
 *   npx tsx scripts/canary-crawl.ts --source <code> [--pages <n>]
 *
 * Examples:
 *   npx tsx scripts/canary-crawl.ts --source willhaben
 *   npx tsx scripts/canary-crawl.ts --source immoscout24 --pages 2
 */

import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, Response } from 'playwright';

import { loadCanaryConfig } from '@immoradar/config';
import {
  classifyScraperError,
  assertCanaryDetail,
  HttpStatusError,
  isEmptyDocument,
  navigateForCapture,
  DEFAULT_BROWSER_CONTEXT_CONFIG,
  setupRequestInterception,
  type CaptureNavigation,
} from '@immoradar/scraper-core';
import type { CrawlProfile, DiscoveryItem, RequestPlan, SourceAdapter } from '@immoradar/contracts';
import { getAdapter } from '../apps/worker-scraper/src/adapter-registry.js';
import {
  EmptyPageError,
  throwIfBlockedSearchPage,
} from '../apps/worker-scraper/src/page-errors.js';
import { assertDiagnosticSourceEnabled } from './diagnostic-sources.js';
import {
  assertSearchResponse,
  canaryBrowserProfile,
  canRetrySearch,
  createCanaryPacer,
  isPlannedDocument,
  navigationError,
  reportedListingCount,
} from './canary-navigation.js';

const SUCCESS_THRESHOLD = 0.8;
const MAX_DETAIL_SAMPLES = 3;
const USAGE = 'Usage: npx tsx scripts/canary-crawl.ts --source <code> [--pages <n>]';

// ── CLI args ────────────────────────────────────────────────────────────────

function parseArgs(): { sourceCode: string; pages: number } {
  const args = process.argv.slice(2);
  let sourceCode = '';
  let pages = 1;

  for (let i = 0; i < args.length; i++) {
    const value = args[i + 1];
    if (args[i] === '--source' && value) {
      sourceCode = value;
      i++;
    } else if (args[i] === '--pages' && value) {
      pages = Number.parseInt(value, 10);
      i++;
    }
  }

  if (!sourceCode || !Number.isInteger(pages) || pages < 1) {
    console.error(USAGE);
    process.exit(1);
  }

  return { sourceCode, pages };
}

// ── Output ──────────────────────────────────────────────────────────────────

function describeNavigation(nav: CaptureNavigation): string {
  const selector = nav.selectorFound === null ? 'none' : nav.selectorFound ? 'hit' : 'miss';
  return `status=${nav.status ?? 'none'} selector=${selector}`;
}

function describeFailure(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return `FAILED ${classifyScraperError(err)}: ${message}`;
}

// Flush each event so an interrupted crawl still leaves diagnostics. Only record structure
// and outcomes: page text, URLs, request headers and exception messages stay out of artifacts.
function report(event: Record<string, string | number | boolean | null>): void {
  const path = process.env.CANARY_REPORT_PATH;
  if (path)
    writeFileSync(path, JSON.stringify(event) + '\n', {
      flag: event.stage === 'start' ? 'w' : 'a',
      mode: 0o600,
    });
}

function pageShape(nav: CaptureNavigation, plan: RequestPlan, html: string) {
  return {
    status: nav.status,
    selectorFound: nav.selectorFound,
    redirected: nav.finalUrl !== plan.url,
    bytes: Buffer.byteLength(html),
    hasHeading: /<h1\b/i.test(html),
    hasJsonLd: /application\/ld\+json/i.test(html),
    hasGraph: /"@graph"\s*:/i.test(html),
  };
}

function reportFailure(stage: string, index: number, err: unknown) {
  const errorClass = classifyScraperError(err);
  report({
    stage,
    index,
    errorClass,
    ...(err instanceof HttpStatusError && { status: err.statusCode }),
  });
  return errorClass;
}

// ── Crawl ───────────────────────────────────────────────────────────────────

/**
 * Up to `count` items spread over the list: the first, the last and evenly in between.
 * The first few results can all be of one kind, such as developer projects, which would hide a
 * parser fault on the rest.
 */
function spreadSample<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  if (count <= 1) return items.slice(0, count);
  const step = (items.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => items[Math.round(i * step)]!);
}

interface CanaryCounts {
  listPages: number;
  listingsFound: number;
  detailAttempted: number;
  detailCaptured: number;
}

async function crawl(
  context: BrowserContext,
  adapter: SourceAdapter<unknown, unknown>,
  sourceCode: string,
  pages: number,
  navigationTimeoutMs: number,
): Promise<CanaryCounts> {
  const counts: CanaryCounts = {
    listPages: 0,
    listingsFound: 0,
    detailAttempted: 0,
    detailCaptured: 0,
  };
  const waitForNavigation = createCanaryPacer(sourceCode);
  let plannedUrl = '';
  if (sourceCode === 'derstandard') {
    // The usual filter allows same-site requests outside the navigation budget.
    await context.route('**/*', async (route) => {
      if (!isPlannedDocument(route.request(), plannedUrl)) return route.abort('blockedbyclient');
      plannedUrl = '';
      await route.continue();
    });
  } else {
    await setupRequestInterception(context);
  }

  async function openPage() {
    const newPage = await context.newPage();
    newPage.setDefaultTimeout(30_000);
    newPage.setDefaultNavigationTimeout(navigationTimeoutMs);
    return newPage;
  }
  let page = await openPage();

  // Distinguish an unreachable host from a document that arrived but never became ready.
  // Only watch this navigation. Subresource and iframe responses say nothing about the listing.
  async function navigate(
    plan: RequestPlan,
    phase: 'list' | 'detail',
    index: number,
    attempt = 1,
  ): Promise<CaptureNavigation> {
    const started = Date.now();
    let responseMs: number | null = null;
    let status: number | null = null;
    function onResponse(response: Response) {
      if (!response.request().isNavigationRequest() || response.frame() !== page.mainFrame())
        return;
      responseMs = Date.now() - started;
      status = response.status();
    }

    page.on('response', onResponse);
    try {
      plannedUrl = plan.url;
      return await navigateForCapture(page, plan, { sourceCode, navigationTimeoutMs });
    } catch (error) {
      const retry =
        process.env.CANARY_RETRY_NO_RESPONSE === 'true' &&
        canRetrySearch({ plan, phase, index, attempt, status, error });
      // Cancel the outstanding GET before trying again in the same context. A response
      // arriving while the page closes also rules out a retry, even if it is a redirect.
      if (retry) await page.close();
      if (!retry || status !== null) throw navigationError(error, status, plan.url);
    } finally {
      page.off('response', onResponse);
      report({
        stage: 'navigation',
        phase,
        index,
        attempt,
        status,
        responseMs,
        elapsedMs: Date.now() - started,
      });
    }

    console.warn('Search timed out before any response. Retrying once in the same session.');
    await waitForNavigation();
    page = await openPage();
    return navigate(plan, phase, index, attempt + 1);
  }

  const profile: CrawlProfile = {
    name: `${sourceCode}-canary`,
    sourceCode,
    maxPages: 1, // As in the discovery worker: one seed page, then the parser's next-page plans
    maxPagesPerRun: pages,
    sortOrder: 'published_desc',
  };

  // ── List pages ──────────────────────────────────────────────────────────

  const items: DiscoveryItem<unknown>[] = [];
  let next: RequestPlan | null = (await adapter.buildDiscoveryRequests(profile))[0] ?? null;

  for (let n = 1; next !== null && n <= pages; n++) {
    const plan: RequestPlan = next;
    next = null; // A failed or empty page ends the crawl, as in the discovery worker

    await waitForNavigation();
    try {
      const nav = await navigate(plan, 'list', n);
      assertSearchResponse(nav);
      const html = await page.content();
      report({ stage: 'list', index: n, ...pageShape(nav, plan, html) });
      if (isEmptyDocument(html)) throw new EmptyPageError();
      const result = await adapter.extractDiscoveryPage({
        page,
        requestPlan: { ...plan, metadata: { ...plan.metadata, html } },
        profile,
        scrapeRunId: 0, // Nothing is persisted
      });
      // As in the discovery worker, an empty challenge page fails instead of reading as an
      // empty search.
      throwIfBlockedSearchPage(result.items.length, html);
      report({ stage: 'discovery', index: n, items: result.items.length });

      counts.listPages++;
      counts.listingsFound += result.items.length;
      items.push(...result.items);
      console.log(
        `list ${n}: ${describeNavigation(nav)} items=${result.items.length} ${nav.finalUrl}`,
      );

      if (result.items.length > 0) next = result.nextPagePlan;
    } catch (err) {
      reportFailure('list', n, err);
      console.log(`list ${n}: ${describeFailure(err)} ${plan.url}`);
      // Stop even if a previous page had enough items to sample.
      return counts;
    }
  }

  // ── Detail pages ────────────────────────────────────────────────────────

  for (const [index, item] of spreadSample(items, MAX_DETAIL_SAMPLES).entries()) {
    const n = index + 1;
    counts.detailAttempted++;

    await waitForNavigation();
    try {
      const plan = (await adapter.buildDetailRequest(item)) ?? { url: item.detailUrl };
      const nav = await navigate(plan, 'detail', n);
      const html = await page.content();
      report({ stage: 'detail', index: n, ...pageShape(nav, plan, html) });
      // The same context the detail worker gives the parser
      const detailContext = {
        page,
        requestPlan: { ...plan, metadata: { ...plan.metadata, html } },
        sourceCode,
        scrapeRunId: 0,
      };
      const capture = await adapter.extractDetailPage(detailContext);
      capture.responseStatus = nav.status;
      capture.availabilityStatus ??= adapter.detectAvailability(detailContext).status;

      const discoveryKey = item.externalId ? `${sourceCode}:${item.externalId}` : null;
      const detailKey = adapter.deriveSourceListingKey(capture);
      const keys =
        discoveryKey === detailKey
          ? `key=${detailKey} (match)`
          : `key=MISMATCH list=${discoveryKey ?? 'none'} detail=${detailKey}`;
      const payload = (capture.payload ?? {}) as Record<string, unknown>;
      // A developer project's lowest unit price, kept apart from the asking price
      const priceFrom = payload.priceFromRaw ?? null;
      report({
        stage: 'extraction',
        index: n,
        extraction: capture.extractionStatus,
        availability: capture.availabilityStatus,
        keyMatch: discoveryKey === detailKey,
        hasTitle: Boolean(payload.titleRaw),
        hasPrice: payload.priceRaw != null || priceFrom != null,
      });

      console.log(`detail ${n}: ${describeNavigation(nav)} ${keys} ${nav.finalUrl}`);
      console.log(
        `  extraction=${capture.extractionStatus} availability=${capture.availabilityStatus}` +
          ` title=${JSON.stringify(payload.titleRaw ?? null)}` +
          ` price=${JSON.stringify(payload.priceRaw ?? null)}` +
          (priceFrom != null ? ` priceFrom=${JSON.stringify(priceFrom)}` : '') +
          (payload.isProjectRaw === true ? ' project' : ''),
      );
      console.log(
        `  area=${JSON.stringify(payload.livingAreaRaw ?? null)}` +
          ` rooms=${JSON.stringify(payload.roomsRaw ?? null)}` +
          ` postcode=${JSON.stringify(payload.postalCodeRaw ?? null)}` +
          ` district=${JSON.stringify(payload.districtRaw ?? null)}` +
          ` geo=${payload.latRaw != null && payload.lonRaw != null ? 'yes' : 'no'}`,
      );

      assertCanaryDetail(capture, discoveryKey, detailKey);
      counts.detailCaptured++;
    } catch (err) {
      console.log(`detail ${n}: ${describeFailure(err)} ${item.detailUrl}`);
      if (reportFailure('detail', n, err) === 'soft_anti_bot') break;
    }
  }

  return counts;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const { sourceCode, pages } = parseArgs();
  assertDiagnosticSourceEnabled(sourceCode);
  const config = loadCanaryConfig();

  let adapter: SourceAdapter<unknown, unknown>;
  try {
    adapter = getAdapter(sourceCode);
  } catch {
    console.error(`No adapter registered for source: ${sourceCode}`);
    process.exit(1);
  }

  console.log(
    `Canary for ${sourceCode}: up to ${pages} list page(s) and ${MAX_DETAIL_SAMPLES} detail pages\n`,
  );

  report({ stage: 'start', sourceCode, parserVersion: adapter.parserVersion, pages });
  const startTime = Date.now();
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let counts: CanaryCounts;

  try {
    browser = await chromium.launch({ headless: config.playwright.headless });
    context = await browser.newContext({
      locale: DEFAULT_BROWSER_CONTEXT_CONFIG.locale,
      timezoneId: DEFAULT_BROWSER_CONTEXT_CONFIG.timezoneId,
      javaScriptEnabled: DEFAULT_BROWSER_CONTEXT_CONFIG.javaScriptEnabled,
      ...canaryBrowserProfile(sourceCode),
    });
    counts = await crawl(
      context,
      adapter,
      sourceCode,
      pages,
      config.playwright.navigationTimeoutMs,
    );
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }

  const successRate =
    counts.detailAttempted > 0 ? counts.detailCaptured / counts.detailAttempted : 0;
  const passed = successRate >= SUCCESS_THRESHOLD;
  // An unanswered or refused first search tells us nothing about listing inventory.
  const listingsFound = reportedListingCount(counts);
  report({ stage: 'summary', ...counts, listingsFound, passed });

  console.log('\n=== Canary Crawl Report ===');
  console.log(`Source:           ${sourceCode}`);
  console.log(`Duration:         ${((Date.now() - startTime) / 1000).toFixed(1)}s`);
  console.log(`List pages:       ${counts.listPages}`);
  console.log(`Listings found:   ${listingsFound ?? 'unknown (no search page captured)'}`);
  console.log(`Detail attempted: ${counts.detailAttempted}`);
  console.log(`Detail captured:  ${counts.detailCaptured}`);
  console.log(`Success rate:     ${(successRate * 100).toFixed(0)}%`);
  console.log(`Result:           ${passed ? 'PASS' : 'FAIL'}`);
  console.log('===========================\n');

  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  reportFailure('fatal', 0, err);
  process.exit(1);
});
