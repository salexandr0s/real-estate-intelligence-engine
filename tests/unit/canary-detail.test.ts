import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertCanaryDetail, classifyScraperError } from '@immoradar/scraper-core';
import { getAdapter } from '../../apps/worker-scraper/src/adapter-registry.js';
import { throwIfBlockedSearchPage } from '../../apps/worker-scraper/src/page-errors.js';

function fixture(source: string, name: string) {
  return readFileSync(
    join('packages', 'source-' + source, 'src', 'fixtures', name + '.html'),
    'utf8',
  );
}

describe('canary evidence', () => {
  it('classifies a challenged RE/MAX search as a block before sampling details', async () => {
    const adapter = getAdapter('remax');
    const profile = { sourceCode: 'remax', name: 'canary' };
    const [plan] = await adapter.buildDiscoveryRequests(profile);
    const html = fixture('remax', 'challenge');
    const result = await adapter.extractDiscoveryPage({
      page: null,
      requestPlan: { ...plan!, metadata: { html } },
      profile,
      scrapeRunId: 0,
    });
    expect(result.items).toHaveLength(0);
    try {
      throwIfBlockedSearchPage(result.items.length, html);
    } catch (error) {
      expect(classifyScraperError(error)).toBe('soft_anti_bot');
      return;
    }
    throw new Error('Canary accepted a challenged search');
  });

  it.each(['willhaben', 'immoscout24', 'derstandard', 'findmyhome'])(
    'accepts a matching %s capture and rejects a different listing or failed response',
    async (sourceCode) => {
      const adapter = getAdapter(sourceCode);
      const profile = { name: 'canary', sourceCode };
      const [plan] = await adapter.buildDiscoveryRequests(profile);
      const { items } = await adapter.extractDiscoveryPage({
        page: null,
        requestPlan: { ...plan!, metadata: { html: fixture(sourceCode, 'discovery-page') } },
        profile,
        scrapeRunId: 0,
      });
      const first = items[0]!;
      const detail = await adapter.buildDetailRequest(first);
      const html = fixture(sourceCode, sourceCode === 'findmyhome' ? 'detail-live' : 'detail-page');
      const ctx = {
        page: null,
        requestPlan: { url: detail?.url ?? first.detailUrl, metadata: { html } },
        sourceCode,
        scrapeRunId: 0,
      };
      const capture = await adapter.extractDetailPage(ctx);
      capture.responseStatus = 200;
      capture.availabilityStatus = adapter.detectAvailability(ctx).status;
      const key = adapter.deriveSourceListingKey(capture);
      const expected = `${sourceCode}:${first.externalId}`;
      expect(() => assertCanaryDetail(capture, expected, key)).not.toThrow();
      expect(() => assertCanaryDetail(capture, `${sourceCode}:other`, key)).toThrow();
      expect(() =>
        assertCanaryDetail({ ...capture, responseStatus: 404 }, expected, key),
      ).toThrow();
      expect(() =>
        assertCanaryDetail({ ...capture, availabilityStatus: 'blocked' }, expected, key),
      ).toThrow();
      expect(() =>
        assertCanaryDetail({ ...capture, extractionStatus: 'parse_failed' }, expected, key),
      ).toThrow();
    },
  );
});
