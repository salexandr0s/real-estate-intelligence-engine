import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDiscoveryPage } from '../discovery.js';
import { parseDetailPage, detectDetailAvailability } from '../detail.js';
import { WohnnetAdapter } from '../adapter.js';

function loadFixture(name: string): string {
  return readFileSync(resolve(__dirname, '..', 'fixtures', name), 'utf-8');
}

describe('WohnnetAdapter', () => {
  const adapter = new WohnnetAdapter();

  it('has correct source metadata', () => {
    expect(adapter.sourceCode).toBe('wohnnet');
    expect(adapter.sourceName).toBe('wohnnet.at');
    expect(adapter.parserVersion).toBe(3);
  });

  it('canonicalizes URLs correctly', () => {
    expect(
      adapter.canonicalizeUrl(
        'https://www.wohnnet.at/immobilien/eigentumswohnung-1020-wien-294241001?ref=search',
      ),
    ).toBe('https://www.wohnnet.at/immobilien/eigentumswohnung-1020-wien-294241001');
  });

  it('strips trailing slash during canonicalization', () => {
    expect(adapter.canonicalizeUrl('https://www.wohnnet.at/immobilien/test-123/')).toBe(
      'https://www.wohnnet.at/immobilien/test-123',
    );
  });

  it('derives source listing key', () => {
    const key = adapter.deriveSourceListingKey({
      sourceCode: 'wohnnet',
      canonicalUrl: 'https://example.com/123',
      detailUrl: 'https://example.com/123',
      extractedAt: new Date().toISOString(),
      payload: { wohnnetId: '296210602' } as never,
      parserVersion: 1,
      extractionStatus: 'captured',
    });
    expect(key).toBe('wohnnet:296210602');
  });

  it('builds discovery requests with page 1 seed only', async () => {
    const plans = await adapter.buildDiscoveryRequests({
      name: 'wien-apartments',
      sourceCode: 'wohnnet',
      maxPages: 3,
    });
    // Adapters now only build page 1; dynamic pagination follows nextPagePlan
    expect(plans.length).toBe(1);
    expect(plans[0]!.url).toContain('seite=1');
  });
});

describe('Discovery page parsing', () => {
  it('extracts listing cards from HTML <a data-id> blocks', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    });

    expect(result.items.length).toBe(3);
    expect(result.pageNumber).toBe(1);
    expect(result.totalEstimate).toBe(1247);
    expect(result.nextPagePlan).not.toBeNull();

    const first = result.items[0]!;
    expect(first.externalId).toBe('296210602');
    expect(first.summaryPayload.titleRaw).toBe('Siebenbrunnengasse 44 - Exklusives Wohngefuehl');
    expect(first.summaryPayload.priceRaw).toBe('615900');
    expect(first.summaryPayload.locationRaw).toBe('1050 Wien');
    expect(first.summaryPayload.roomsRaw).toBe('2');
    expect(first.summaryPayload.areaRaw).toBe('65,12');
    expect(first.detailUrl).toContain('296210602');
  });

  it('extracts all three listings with correct data', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    });

    const second = result.items[1]!;
    expect(second.externalId).toBe('301445018');
    expect(second.summaryPayload.titleRaw).toBe('Moderne Stadtwohnung nahe Augarten');
    expect(second.summaryPayload.priceRaw).toBe('349000');
    expect(second.summaryPayload.roomsRaw).toBe('3');
    expect(second.summaryPayload.areaRaw).toBe('88');

    const third = result.items[2]!;
    expect(third.externalId).toBe('298877200');
    expect(third.summaryPayload.titleRaw).toBe('Altbaujuwel im Botschaftsviertel');
    expect(third.summaryPayload.priceRaw).toBe('1250000');
    expect(third.summaryPayload.roomsRaw).toBe('4');
    expect(third.summaryPayload.areaRaw).toBe('112,50');
  });

  it('extracts features from badge-secondary spans', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    });

    const first = result.items[0]!;
    expect(first.summaryPayload.features).toContain('Balkon');
    expect(first.summaryPayload.features).toContain('Terrasse');
    // "11 Bilder" is also a badge-secondary
    expect(first.summaryPayload.features).toContain('11 Bilder');

    const third = result.items[2]!;
    expect(third.summaryPayload.features).toContain('Terrasse');
    expect(third.summaryPayload.features).toContain('Garten');
  });

  it('detects pagination and builds next page plan', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).not.toBeNull();
    expect(result.nextPagePlan!.url).toContain('seite=2');
    expect(result.nextPagePlan!.metadata?.['page']).toBe(2);
  });

  it('returns empty result for pages without listing cards', () => {
    const html = '<html><body>No listings here</body></html>';
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien?seite=1',
      metadata: { page: 1 },
    });
    expect(result.items.length).toBe(0);
    expect(result.nextPagePlan).toBeNull();
  });

  it('returns nextPagePlan when more pages exist', () => {
    const html = `<!DOCTYPE html>
<html><body>
<div class="search-results">
  <a href="/immobilien/test-123001" data-id="123001" data-title="Test Listing">
    <div class="realty realty-result">
      <div class="realty-content">
        <div class="realty-detail-title-address"><div class="col-10"><p class="h4">Test Listing</p></div></div>
        <div class="realty-detail-area-rooms">
          <div class="col"><b>60</b> m&sup2;</div>
          <div class="col"><b>2</b> Zimmer</div>
          <div class="col text-right"><b>250.000 &euro;</b></div>
        </div>
      </div>
    </div>
  </a>
</div>
<nav><ul class="pagination">
  <li class="page-item active"><a class="page-link" href="?seite=1">1</a></li>
  <li class="page-item"><a class="page-link" href="?seite=2">2</a></li>
  <li class="page-item"><a class="page-link" href="?seite=3">3</a></li>
</ul></nav>
</body></html>`;
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).not.toBeNull();
    expect(result.nextPagePlan!.url).toContain('seite=2');
    expect(result.nextPagePlan!.metadata!['page']).toBe(2);
  });

  it('returns nextPagePlan null when no items found', () => {
    const html = '<html><body><div class="search-results"></div></body></html>';
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien?seite=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).toBeNull();
  });

  it('handles last page with no next page link', () => {
    const html = `<!DOCTYPE html>
<html><body>
<div class="search-results">
  <!-- Realty -->
  <a href="/immobilien/test-999001" data-id="999001" data-title="Last Page Listing">
    <div class="realty realty-result">
      <div class="realty-content">
        <div class="realty-detail-title-address"><div class="col-10"><p class="h4">Last Page Listing</p></div></div>
        <div class="realty-detail-area-rooms">
          <div class="col"><b>50</b> m&sup2;</div>
          <div class="col"><b>2</b> Zimmer</div>
          <div class="col text-right"><b>200.000 &euro;</b></div>
        </div>
      </div>
    </div>
  </a>
</div>
<nav><ul class="pagination">
  <li class="page-item active"><a class="page-link" href="?seite=5">5</a></li>
</ul></nav>
</body></html>`;
    const result = parseDiscoveryPage(html, 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien?seite=5',
      metadata: { page: 5 },
    });
    expect(result.items.length).toBe(1);
    expect(result.items[0]!.externalId).toBe('999001');
    // No seite=6 link exists, so no next page
    expect(result.nextPagePlan).toBeNull();
  });
});

describe('Detail page parsing', () => {
  it('extracts data from JSON-LD Product and dataLayer', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://www.wohnnet.at/immobilien/eigentumswohnung-1050-wien-margareten-kauf-2-zimmer-296210602',
      'wohnnet',
      1,
    );

    expect(result.extractionStatus).toBe('captured');
    expect(result.externalId).toBe('296210602');

    const p = result.payload;
    expect(p.titleRaw).toBe('Siebenbrunnengasse 44 - Exklusives Wohngefuehl');
    expect(p.priceRaw).toBe('615900');
    expect(p.descriptionRaw).toContain('Balkon');
    expect(p.descriptionRaw).toContain('Naschmarkt');
    expect(p.livingAreaRaw).toBe('65.12');
    expect(p.roomsRaw).toBe('2');
    expect(p.propertyTypeRaw).toBe('Eigentumswohnung');
    expect(p.operationTypeRaw).toBe('sale');
    expect(p.postalCodeRaw).toBe('1050');
    expect(p.cityRaw).toBe('Wien');
    expect(p.districtRaw).toBe('Margareten');
    expect(p.contactName).toBe('Mag. Maria Steiner');
    expect(p.brokerCompany).toBe('Wiener Immobilien Kontor GmbH');
    expect(p.contactPhone).toBe('+43 1 555 1234');
    expect(p.contactEmail).toBe('info@wik-immo.at');
  });

  it('extracts wohnnetId from var realtyId', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/test-999', 'wohnnet', 1);
    expect(result.payload.wohnnetId).toBe('296210602');
  });

  it('extracts Eckdaten fields from HTML tables', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://www.wohnnet.at/immobilien/eigentumswohnung-1050-wien-margareten-kauf-2-zimmer-296210602',
      'wohnnet',
      1,
    );

    const p = result.payload;
    expect(p.floorRaw).toContain('3');
    expect(p.yearBuiltRaw).toBe('1895');
    expect(p.conditionRaw).toBe('Erstbezug nach Sanierung');
    expect(p.heatingTypeRaw).toBe('Fussbodenheizung');
  });

  it('extracts energy certificate class', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.energyCertificateRaw).toBe('B');
  });

  it('extracts feature areas (Balkon m2)', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.balconyAreaRaw).toBe('5.8');
  });

  it('extracts coordinates from map data attributes', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.latRaw).toBe('48.1920');
    expect(result.payload.lonRaw).toBe('16.3560');
  });

  it('extracts images from gallery', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.images.length).toBe(4);
    expect(result.payload.images[0]).toContain('api.wohnnet.at');
  });

  it('extracts street from HTML address section', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.streetRaw).toBe('Siebenbrunnengasse 44');
    expect(result.payload.addressRaw).toContain('1050 Wien');
  });

  it('extracts operating cost and commission from Eckdaten', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    expect(result.payload.operatingCostRaw).toContain('285');
    expect(result.payload.commissionRaw).toContain('3%');
  });

  it('handles parse failure gracefully', () => {
    const html = '<html><body>Empty</body></html>';
    const result = parseDetailPage(html, 'https://example.com/test-123', 'wohnnet', 1);
    expect(result.extractionStatus).toBe('parse_failed');
    expect(result.payload.wohnnetId).toBe('123');
    expect(result.payload.operationTypeRaw).toBeNull();
  });

  it('returns empty result for missing data sources', () => {
    const html = '<html><body><h1>Error page</h1></body></html>';
    const result = parseDetailPage(
      html,
      'https://www.wohnnet.at/immobilien/test-999',
      'wohnnet',
      1,
    );
    expect(result.externalId).toBe('999');
    expect(result.payload.priceRaw).toBeNull();
    expect(result.payload.livingAreaRaw).toBeNull();
    expect(result.extractionStatus).toBe('parse_failed');
  });

  it('builds attributes map from extracted data', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(html, 'https://example.com/296210602', 'wohnnet', 1);
    const attrs = result.payload.attributesRaw ?? {};
    expect(attrs['numberOfRooms']).toBe('2');
    expect(attrs['yearBuilt']).toBe('1895');
    expect(attrs['price']).toBe('615900');
    expect(attrs['propertyType']).toBe('Eigentumswohnung');
    expect(attrs['energyClass']).toBe('B');
    expect(attrs['contactName']).toBe('Mag. Maria Steiner');
    expect(attrs['contactPhone']).toBe('+43 1 555 1234');
    expect(attrs['contactEmail']).toBe('info@wik-immo.at');
  });

  it('reads the price from a JSON-LD offers array when the dataLayer is missing', () => {
    // Live pages list offers as an array with a numeric price.
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Anlegerwohnung","offers":[{"@type":"Offer","price":329400}]}</script>`;
    const result = parseDetailPage(
      html,
      'https://www.wohnnet.at/immobilien/test-290000001',
      'wohnnet',
      2,
    );
    expect(result.payload.priceRaw).toBe('329400');
  });

  it('derives the key discovery gave the sighting', async () => {
    const adapter = new WohnnetAdapter();
    const item = parseDiscoveryPage(loadFixture('discovery-page.html'), 'wohnnet', {
      url: 'https://www.wohnnet.at/immobilien/eigentumswohnungen/wien?seite=1',
      metadata: { page: 1 },
    }).items[0]!;
    const plan = await adapter.buildDetailRequest(item);
    const capture = parseDetailPage(loadFixture('detail-page.html'), plan!.url, 'wohnnet', 1);

    // The discovery worker keys a sighting as `${sourceCode}:${externalId}`.
    expect(adapter.deriveSourceListingKey(capture)).toBe(`wohnnet:${item.externalId}`);
  });
});

describe('Wohnnet detail identity and availability', () => {
  const adapter = new WohnnetAdapter();
  const url = 'https://www.wohnnet.at/immobilien/gartenwohnung-kauf-290000002?ref=search';
  const graph = loadFixture('detail-graph.html');

  it('reads the offer and property facts from separate nodes of the same listing', () => {
    const detail = parseDetailPage(graph, url, 'wohnnet', adapter.parserVersion);
    expect(detail.extractionStatus).toBe('captured');
    expect(detail.availabilityStatus).toBe('available');
    expect(adapter.deriveSourceListingKey(detail)).toBe('wohnnet:290000002');
    expect(detail.payload).toMatchObject({
      titleRaw: 'Gartenwohnung in Wien',
      priceRaw: '351300',
      livingAreaRaw: 63.04,
      roomsRaw: '2',
      propertyTypeRaw: 'Wohnung',
      postalCodeRaw: '1210',
      districtRaw: 'Floridsdorf',
      brokerCompany: 'Beispiel GmbH',
      images: ['https://www.wohnnet.at/bilder/example.jpg'],
    });
  });

  it('keeps three decimal places in a numeric floor area distinct from thousands', () => {
    const detail = parseDetailPage(
      graph.replace('63.04', '63.125'),
      url,
      'wohnnet',
      adapter.parserVersion,
    );
    expect(detail.payload.livingAreaRaw).toBe(63.125);
  });

  it.each([
    [
      'another listing',
      graph
        .replace(/<link rel="canonical"[^>]+>/, '')
        .replaceAll('290000002', '290009999')
        .replace('<h1 class="h4">', '<h1>Verkauft '),
      'unknown',
    ],
    [
      'an unrelated product',
      graph.replace(/"url": "([^"]+)-290000002"/, '"url": "$1-290009999"'),
      'unknown',
    ],
    [
      'search results',
      '<h1>Suchergebnis</h1><script>dataLayer = [{"page":"search"}];</script>',
      'unknown',
    ],
    [
      'a challenge',
      graph.replace(/<title>.*?<\/title>/, '<title>Just a moment...</title>'),
      'blocked',
    ],
    ['a removal notice', loadFixture('detail-sold.html'), 'removed'],
    ['a service outage', '<h1>Dieser Dienst ist nicht mehr verfügbar.</h1>', 'unknown'],
    ['a sold offer', graph.replace('InStock', 'SoldOut'), 'sold'],
  ])('does not capture %s as an active listing', async (_label, html, status) => {
    const ctx = {
      page: null,
      requestPlan: { url, metadata: { html } },
      sourceCode: 'wohnnet',
      scrapeRunId: 0,
    };
    const capture = await adapter.extractDetailPage(ctx);
    expect(capture.extractionStatus).not.toBe('captured');
    expect(capture.availabilityStatus).toBe(status);
    expect(adapter.detectAvailability(ctx).status).toBe(status);
    expect(capture.payload.statusRaw).not.toBe('active');
    expect(capture.payload.priceRaw).toBeNull();
  });
});

describe('Availability detection', () => {
  it('detects available listing (has JSON-LD Product)', () => {
    const html = loadFixture('detail-page.html');
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('available');
  });

  it('detects removed listing (nicht mehr verfuegbar)', () => {
    const html = loadFixture('detail-sold.html');
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('removed');
  });

  it('detects sold listing from its headline', () => {
    const html = '<html><body><h1>Das Objekt wurde bereits verkauft.</h1></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('sold');
  });

  it('detects reserved listing from its headline', () => {
    const html = '<html><body><h1>Dieses Objekt ist reserviert.</h1></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('reserved');
  });

  it('detects rented listing from its headline', () => {
    const html = '<html><head><title>Bereits vermietet</title></head><body></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('rented');
  });

  it('stays available when the description says "bereits vermietet"', () => {
    // Investor flats are sold with the tenant in place, and projects list their sold units.
    const html = loadFixture('detail-tenanted.html');
    expect(detectDetailAvailability(html).status).toBe('available');
  });

  it('ignores status words outside the headline', () => {
    const html = '<html><body><p>Die Wohnung ist bereits vermietet.</p></body></html>';
    expect(detectDetailAvailability(html).status).toBe('unknown');
  });

  it('detects a challenge page', () => {
    const html = '<html><head><title>Just a moment...</title></head><body></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('blocked');
  });

  it('is not blocked by the reCAPTCHA and consent scripts the site loads', () => {
    // A false blocked fails the detail job and counts toward the source's breaker.
    const html = `<html><head><title>Wohnprojekt in Wien</title>
      <script src="https://www.gstatic.com/recaptcha/releases/release/recaptcha__de_at.js"></script>
      </head><body><script type="text/x-blocked-script">loadForm();</script></body></html>`;
    expect(detectDetailAvailability(html).status).toBe('unknown');
  });

  it('returns unknown for ambiguous content', () => {
    const html = '<html><body><p>Something else entirely.</p></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('unknown');
  });

  it('detects available via dataLayer when no JSON-LD present', () => {
    const html = `<html><body>
<script>
  dataLayer = [{"dL-preis": "500000"}];
</script>
</body></html>`;
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('available');
  });
});
