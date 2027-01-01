import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDiscoveryPage } from '../discovery.js';
import { parseDetailPage, detectDetailAvailability } from '../detail.js';
import { DerStandardAdapter } from '../adapter.js';

function loadFixture(name: string): string {
  return readFileSync(resolve(__dirname, '..', 'fixtures', name), 'utf-8');
}

describe('DerStandardAdapter', () => {
  const adapter = new DerStandardAdapter();

  it('has correct source metadata', () => {
    expect(adapter.sourceCode).toBe('derstandard');
    expect(adapter.sourceName).toBe('derstandard.at Immobilien');
    expect(adapter.parserVersion).toBe(3);
  });

  it('canonicalizes URLs correctly', () => {
    expect(
      adapter.canonicalizeUrl('https://immobilien.derstandard.at/detail/15086452/slug?ref=search'),
    ).toBe('https://immobilien.derstandard.at/detail/15086452/slug');
  });

  it('strips trailing slash during canonicalization', () => {
    expect(adapter.canonicalizeUrl('https://immobilien.derstandard.at/detail/15086452/slug/')).toBe(
      'https://immobilien.derstandard.at/detail/15086452/slug',
    );
  });

  it('derives source listing key', () => {
    const key = adapter.deriveSourceListingKey({
      sourceCode: 'derstandard',
      canonicalUrl: 'https://immobilien.derstandard.at/detail/15086452/slug',
      detailUrl: 'https://immobilien.derstandard.at/detail/15086452/slug',
      extractedAt: new Date().toISOString(),
      payload: { standardId: '15086452' } as never,
      parserVersion: 2,
      extractionStatus: 'captured',
    });
    expect(key).toBe('derstandard:15086452');
  });

  it('builds discovery requests with page 1 seed only', async () => {
    const plans = await adapter.buildDiscoveryRequests({
      name: 'derstandard-wien',
      sourceCode: 'derstandard',
      maxPages: 3,
    });
    // Adapters now only build page 1; dynamic pagination follows nextPagePlan
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      url: 'https://immobilien.derstandard.at/suche/wien/kaufen-wohnung',
      metadata: { page: 1 },
    });
  });

  it('uses correct waitForSelector for discovery', async () => {
    const plans = await adapter.buildDiscoveryRequests({
      name: 'derstandard-wien',
      sourceCode: 'derstandard',
      maxPages: 1,
    });
    expect(plans[0]!.waitForSelector).toBe('a[href*="/detail/"]');
  });

  it('builds detail request from discovery item', async () => {
    const plan = await adapter.buildDetailRequest({
      detailUrl: '/detail/15086452/slug',
      sourceCode: 'derstandard',
      discoveredAt: new Date().toISOString(),
      summaryPayload: {
        standardId: '15086452',
        detailUrl: '/detail/15086452/slug',
        titleRaw: 'Test',
        priceRaw: '460000',
        locationRaw: '1070 Wien',
        roomsRaw: '3',
        areaRaw: '87',
      },
    });
    expect(plan).not.toBeNull();
    expect(plan!.url).toBe('https://immobilien.derstandard.at/detail/15086452/slug');
    expect(plan!.waitForSelector).toBe('h1');
  });

  it('builds detail request for absolute URLs', async () => {
    const plan = await adapter.buildDetailRequest({
      detailUrl: 'https://immobilien.derstandard.at/detail/15086452/slug',
      sourceCode: 'derstandard',
      discoveredAt: new Date().toISOString(),
      summaryPayload: {
        standardId: '15086452',
        detailUrl: 'https://immobilien.derstandard.at/detail/15086452/slug',
        titleRaw: 'Test',
        priceRaw: null,
        locationRaw: null,
        roomsRaw: null,
        areaRaw: null,
      },
    });
    expect(plan!.url).toBe('https://immobilien.derstandard.at/detail/15086452/slug');
  });
});

describe('Discovery page parsing', () => {
  it('extracts listing cards from HTML anchors', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });

    expect(result.items.length).toBe(3);
    expect(result.pageNumber).toBe(1);

    const first = result.items[0]!;
    expect(first.externalId).toBe('15086452');
    expect(first.sourceCode).toBe('derstandard');
    expect(first.summaryPayload.standardId).toBe('15086452');
    expect(first.summaryPayload.titleRaw).toBe(
      'Innenhof-Idylle nur wenige Schritte zur Neubaugasse - A',
    );
    expect(first.summaryPayload.priceRaw).toBe('460000');
    expect(first.summaryPayload.locationRaw).toBe('1070 Wien');
    expect(first.summaryPayload.roomsRaw).toBe('3');
    expect(first.summaryPayload.areaRaw).toBe('87');
    expect(first.detailUrl).toBe(
      '/detail/15086452/innenhof-idylle-nur-wenige-schritte-zur-neubaugasse-a-',
    );
    expect(first.canonicalUrl).toContain('immobilien.derstandard.at');
    expect(first.discoveredAt).toBeTruthy();
  });

  it('parses all three listings correctly', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });

    const second = result.items[1]!;
    expect(second.externalId).toBe('15086500');
    expect(second.summaryPayload.titleRaw).toBe('Moderne 2-Zimmer Wohnung mit Balkon');
    expect(second.summaryPayload.priceRaw).toBe('219000');
    expect(second.summaryPayload.roomsRaw).toBe('2');
    expect(second.summaryPayload.areaRaw).toBe('52.3');

    const third = result.items[2]!;
    expect(third.externalId).toBe('15086600');
    expect(third.summaryPayload.titleRaw).toContain('Penthouse');
    expect(third.summaryPayload.priceRaw).toBe('520000');
    expect(third.summaryPayload.roomsRaw).toBe('4');
    expect(third.summaryPayload.areaRaw).toBe('112');
  });

  it('takes every detail link once, relative or absolute, in a list item or not', () => {
    const result = parseDiscoveryPage(loadFixture('discovery-links.html'), 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });

    // The example.com link is not a derstandard listing.
    expect(result.items.map((item) => item.externalId)).toEqual([
      '15086452',
      '15086500',
      '15086600',
    ]);
    const [first, second, third] = result.items;
    // 15086452 is linked first from outside the list; its card still supplies the fields.
    expect(first!.detailUrl).toBe(
      '/detail/15086452/innenhof-idylle-nur-wenige-schritte-zur-neubaugasse-a-',
    );
    expect(first!.summaryPayload).toMatchObject({
      titleRaw: 'Innenhof-Idylle nur wenige Schritte zur Neubaugasse - A',
      locationRaw: '1070 Wien',
      areaRaw: '87',
      roomsRaw: '3',
      priceRaw: '460000',
    });
    // The tag list nested in the card doesn't cut the card short.
    expect(second!.summaryPayload).toMatchObject({ areaRaw: '52.3', priceRaw: '219000' });
    expect(third!.summaryPayload).toMatchObject({
      titleRaw: 'Penthouse mit Dachterrasse, 1090 Wien',
      priceRaw: null,
    });
  });

  it('keys a discovered listing the way its detail page is keyed', async () => {
    const adapter = new DerStandardAdapter();
    const item = parseDiscoveryPage(loadFixture('discovery-links.html'), 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    }).items[0]!;

    const plan = await adapter.buildDetailRequest(item);
    const detail = parseDetailPage(
      loadFixture('detail-page.html'),
      plan!.url,
      'derstandard',
      adapter.parserVersion,
    );

    // The discovery worker keys a sighting as `${sourceCode}:${externalId}`.
    expect(adapter.deriveSourceListingKey(detail)).toBe(`derstandard:${item.externalId}`);
  });

  it('detects pagination from next page link', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).not.toBeNull();
    expect(result.nextPagePlan!.url).toContain('page=2');
    expect(result.nextPagePlan!.metadata?.page).toBe(2);
  });

  it('returns null totalEstimate (HTML cards have no total count)', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });
    expect(result.totalEstimate).toBeNull();
  });

  it('strips query params from detail URLs', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });
    // The fixture href has ?src=search&pos=1 but detailUrl should be clean
    expect(result.items[0]!.detailUrl).not.toContain('?');
    expect(result.items[0]!.detailUrl).not.toContain('src=');
  });

  it('normalizes Austrian decimal format in area', () => {
    const html = loadFixture('discovery-page.html');
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });
    // Second listing has "52,3 m²" -> should be "52.3"
    expect(result.items[1]!.summaryPayload.areaRaw).toBe('52.3');
  });

  it('returns empty result for missing listing cards', () => {
    const html = '<html><body>No data here</body></html>';
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche?page=1',
      metadata: { page: 1 },
    });
    expect(result.items.length).toBe(0);
    expect(result.nextPagePlan).toBeNull();
  });

  it('returns empty result for page with no detail links', () => {
    const html = '<html><body><a href="/other/page">Not a listing</a></body></html>';
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/?page=1',
      metadata: { page: 1 },
    });
    expect(result.items.length).toBe(0);
    expect(result.nextPagePlan).toBeNull();
  });

  it('returns nextPagePlan when more pages exist', () => {
    const html = `<html><body>
      <li class="box resultitem">
        <a href="/detail/88001/test-listing?src=search&pos=1">
          <h2>Pagination Test Listing</h2>
          <span class="adress">1010 Wien</span>
          <span>Wohnfläche</span>75 m²
          <span>Zimmer</span> 3
          <span>Kaufpreis</span>€ 400.000
        </a>
      </li>
      <nav>
        <a href="/immobiliensuche?page=1">1</a>
        <a href="/immobiliensuche?page=2">2</a>
        <a href="/immobiliensuche?page=3">3</a>
      </nav>
    </body></html>`;
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche/i/kaufen/wohnung/wien?page=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).not.toBeNull();
    expect(result.nextPagePlan!.url).toContain('page=2');
    expect(result.nextPagePlan!.metadata!.page).toBe(2);
  });

  it('returns nextPagePlan null when no items found', () => {
    const html = `<html><body>
      <nav><a href="/immobiliensuche?page=2">2</a></nav>
    </body></html>`;
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche?page=1',
      metadata: { page: 1 },
    });
    expect(result.nextPagePlan).toBeNull();
  });

  it('returns no next page when there is no pagination link', () => {
    const html = `<html><body>
      <li class="box resultitem">
        <a href="/detail/99999/test-listing">
          <h2>Test Listing</h2>
          <span class="adress">1010 Wien</span>
          <span>Wohnfläche</span>50 m²
          <span>Zimmer</span> 2
          <span>Kaufpreis</span>€ 300.000
        </a>
      </li>
    </body></html>`;
    const result = parseDiscoveryPage(html, 'derstandard', {
      url: 'https://immobilien.derstandard.at/immobiliensuche?page=1',
      metadata: { page: 1 },
    });
    expect(result.items.length).toBe(1);
    expect(result.nextPagePlan).toBeNull();
  });
});

describe('Discovery page parsing (card layout)', () => {
  const plan = {
    url: 'https://immobilien.derstandard.at/suche/wien/kaufen-wohnung',
    metadata: { page: 1 },
  };

  it('reads a card from its address, price span and footer', () => {
    const result = parseDiscoveryPage(loadFixture('discovery-cards.html'), 'derstandard', plan);
    const card = result.items.find((item) => item.externalId === '90000003');

    // The 17 m² in the title is the terrace, not the flat.
    expect(card?.summaryPayload).toMatchObject({
      titleRaw: '3-Zimmer-Wohnung mit 17 m² Terrasse',
      locationRaw: '1190 Wien, Musterstraße, Döbling',
      priceRaw: '649000',
      areaRaw: '112',
      roomsRaw: '3',
    });
  });

  it("gives each project unit its own figures, never the project's range", () => {
    const result = parseDiscoveryPage(loadFixture('discovery-cards.html'), 'derstandard', plan);

    // The project page is not a listing, so only its units and the regular card count.
    expect(result.items.map((item) => item.externalId)).toEqual([
      '90000001',
      '90000002',
      '90000003',
    ]);
    expect(result.items[0]!.summaryPayload).toMatchObject({
      titleRaw: 'Wohnen am Musterpark',
      locationRaw: '1030 Wien',
      priceRaw: '387000',
      areaRaw: '46.72',
      roomsRaw: '2',
    });
    // A unit without a price must not take the cheapest unit's.
    expect(result.items[1]!.summaryPayload).toMatchObject({
      priceRaw: null,
      areaRaw: '231.74',
      roomsRaw: '6',
    });
  });

  it('follows the pager buttons and stops after the last page', () => {
    const html = loadFixture('discovery-cards.html');
    const next = parseDiscoveryPage(html, 'derstandard', plan).nextPagePlan;
    expect(next?.url).toBe('https://immobilien.derstandard.at/suche/wien/kaufen-wohnung?page=2');
    expect(next?.metadata?.page).toBe(2);

    // No button names a page after 500.
    const last = parseDiscoveryPage(html, 'derstandard', { ...plan, metadata: { page: 500 } });
    expect(last.nextPagePlan).toBeNull();
  });
});

describe('Detail page parsing — JSON-LD (current layout)', () => {
  const url = 'https://immobilien.derstandard.at/detail/90000001';

  it('reads the listing from its JSON-LD and labelled facts', () => {
    const result = parseDetailPage(loadFixture('detail-jsonld.html'), url, 'derstandard', 3);

    expect(result.extractionStatus).toBe('captured');
    expect(result.externalId).toBe('90000001');
    // The page title and the similar listings also carry prices and room counts.
    expect(result.payload).toMatchObject({
      titleRaw: 'Erstbezug mit Balkon am Musterpark',
      priceRaw: '387000',
      livingAreaRaw: '46,72',
      roomsRaw: '2',
      postalCodeRaw: '1030',
      cityRaw: 'Wien',
      streetRaw: null,
      propertyTypeRaw: 'Apartment',
      conditionRaw: 'Erstbezug',
      energyCertificateRaw: 'A',
      heatingTypeRaw: 'Fernwärme',
      operatingCostRaw: '299.88',
    });
    expect(result.payload.attributesRaw).toMatchObject({
      features: ['Fahrstuhl', 'Keller', 'Balkon'],
      hasBalcony: true,
      hasElevator: true,
      hasGarden: false,
    });
    expect(result.payload.images).toHaveLength(2);
  });

  it('fails a current page without JSON-LD instead of reading numbers from its text', () => {
    const html = loadFixture('detail-jsonld.html').replace(
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      '',
    );

    // The text patterns would read the "€ 387.000" in the title as the room count.
    expect(parseDetailPage(html, url, 'derstandard', 3).extractionStatus).toBe('parse_failed');
  });

  it('keeps the thousands dot of a price the JSON-LD gives as a string', () => {
    const html = loadFixture('detail-jsonld.html').replace(/("price":\s*)\d+/, '$1"649.000"');
    // Normalization reads "649.000" as 649,000 euros; Number("649.000") is 649.
    expect(parseDetailPage(html, url, 'derstandard', 3).payload.priceRaw).toBe('649.000');

    // "0" is no price, so the labelled Kaufpreis counts.
    const zero = loadFixture('detail-jsonld.html').replace(/("price":\s*)\d+/, '$1"0"');
    expect(parseDetailPage(zero, url, 'derstandard', 3).payload.priceRaw).toBe('387000');
  });

  it('writes fractional numbers with two decimals, never three', () => {
    // Normalization reads "72.125" as 72,125 m², taking the dot for a thousands separator.
    const html = loadFixture('detail-jsonld.html')
      .replace(/Wohnfläche/g, 'Fläche')
      .replace(/("floorSize":\s*\{[^}]*"value":\s*)[\d.]+/, '$1 72.125');
    expect(parseDetailPage(html, url, 'derstandard', 3).payload.livingAreaRaw).toBe('72.13');

    const embedded =
      '<script type="application/json" id="listing-detail-data">' +
      '{"id": 90000001, "title": "Test", "livingArea": 72.125, "operatingCosts": 299.875}' +
      '</script>';
    expect(parseDetailPage(embedded, url, 'derstandard', 3).payload).toMatchObject({
      livingAreaRaw: '72.13',
      operatingCostRaw: '299.88',
    });
  });

  it('keys the listing by the ID in its URL, as discovery does', async () => {
    const adapter = new DerStandardAdapter();
    const item = parseDiscoveryPage(loadFixture('discovery-cards.html'), 'derstandard', {
      url: 'https://immobilien.derstandard.at/suche/wien/kaufen-wohnung?page=1',
      metadata: { page: 1 },
    }).items.find((card) => card.externalId === '90000003')!;
    const detailUrl = (await adapter.buildDetailRequest(item))!.url;

    // The JSON-LD and the embedded JSON both name listing 90000001.
    const html = loadFixture('detail-jsonld.html');
    const fromJsonLd = parseDetailPage(html, detailUrl, 'derstandard', 3);
    expect(adapter.deriveSourceListingKey(fromJsonLd)).toBe('derstandard:90000003');
    const embedded =
      '<script type="application/json" id="listing-detail-data">' +
      '{"id": 90000001, "title": "Test"}</script>';
    expect(parseDetailPage(embedded, detailUrl, 'derstandard', 3).externalId).toBe('90000003');

    // A URL without an ID leaves the JSON-LD identifier.
    const noId = 'https://immobilien.derstandard.at/detail/';
    expect(parseDetailPage(html, noId, 'derstandard', 3).externalId).toBe('90000001');
  });
});

describe('Detail page parsing — DOM fallback (real HTML format)', () => {
  it('extracts full listing data from DOM-rendered HTML', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/15086452/innenhof-idylle',
      'derstandard',
      2,
    );

    expect(result.extractionStatus).toBe('captured');
    expect(result.externalId).toBe('15086452');
    expect(result.sourceCode).toBe('derstandard');

    const p = result.payload;
    expect(p.standardId).toBe('15086452');
    expect(p.titleRaw).toBe('Innenhof-Idylle nur wenige Schritte zur Neubaugasse');
    expect(p.descriptionRaw).toContain('Helle, sanierte Altbauwohnung');
    expect(p.descriptionRaw).toContain('Balkon');
    expect(p.priceRaw).toBe('460000');
    expect(p.livingAreaRaw).toBe('87');
    expect(p.roomsRaw).toBe('3');
    expect(p.floorRaw).toBe('4');
    expect(p.yearBuiltRaw).toBe('1910');
    expect(p.cityRaw).toBe('Wien');
    expect(p.postalCodeRaw).toBe('1070');
    expect(p.districtRaw).toBe('7. Bezirk');
    expect(p.streetRaw).toBe('Neubaugasse 18');
    expect(p.operationTypeRaw).toBe('sale');
    expect(p.heatingTypeRaw).toBe('Fernw\u00E4rme');
    expect(p.energyCertificateRaw).toBe('B');
    expect(p.contactName).toBe('Immobilien Wien GmbH');
    expect(p.contactPhone).toBe('+43 1 234 5678');
    expect(p.images).toHaveLength(2);
    expect(p.images[0]).toContain('15086452');
  });

  it('extracts coordinates from data attributes', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/15086452/slug',
      'derstandard',
      2,
    );
    expect(result.payload.latRaw).toBe('48.2010');
    expect(result.payload.lonRaw).toBe('16.3490');
  });

  it('extracts features into attributesRaw', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/15086452/slug',
      'derstandard',
      2,
    );
    const attrs = result.payload.attributesRaw as Record<string, unknown>;
    expect(attrs.features).toEqual(['Balkon', 'Lift', 'Kellerabteil']);
    expect(attrs.hasBalcony).toBe(true);
    expect(attrs.hasElevator).toBe(true);
    expect(attrs.hasTerrace).toBe(false);
    expect(attrs.hasGarden).toBe(false);
  });

  it('sets DOM-unavailable fields to null', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/15086452/slug',
      'derstandard',
      2,
    );
    const p = result.payload;
    // These fields are not available in DOM-rendered pages
    expect(p.usableAreaRaw).toBeNull();
    expect(p.propertyTypeRaw).toBeNull();
    expect(p.propertySubtypeRaw).toBeNull();
    expect(p.conditionRaw).toBeNull();
    expect(p.operatingCostRaw).toBeNull();
  });

  it('sets canonicalUrl without query params', () => {
    const html = loadFixture('detail-page.html');
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/15086452/slug?tracking=abc&ref=search',
      'derstandard',
      2,
    );
    expect(result.canonicalUrl).toBe('https://immobilien.derstandard.at/detail/15086452/slug');
  });
});

describe('Detail page parsing — JSON primary path', () => {
  it('prefers embedded JSON when both paths could work', () => {
    // Build HTML that has both embedded JSON and DOM content
    const html = `
      <html><body>
      <h1>DOM Title</h1>
      <div class="price-section"><span>Kaufpreis</span><span>\u20AC 999.000</span></div>
      <script type="application/json" id="listing-detail-data">
        {"id": 77777, "title": "JSON Title", "description": null, "price": 500000,
         "livingArea": 60, "usableArea": null, "rooms": 2, "floor": 1, "yearBuilt": null,
         "address": {"postalCode": "1010", "city": "Wien", "district": "Innere Stadt", "street": null},
         "coordinates": null, "images": [], "contact": null,
         "propertyType": null, "subType": null, "heatingType": null, "condition": null,
         "energyCertificate": null, "features": [], "operatingCosts": null, "status": "active"}
      </script>
      </body></html>`;
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/77777/test',
      'derstandard',
      2,
    );
    // Should use JSON path, not DOM
    expect(result.payload.titleRaw).toBe('JSON Title');
    expect(result.payload.priceRaw).toBe('500000');
  });

  it('returns empty result for missing fields in JSON', () => {
    const html = `<script type="application/json" id="listing-detail-data">
      {"id": 77777, "title": "", "description": null, "price": null, "livingArea": null,
       "usableArea": null, "rooms": null, "floor": null, "yearBuilt": null,
       "address": {"postalCode": "1010", "city": "Wien", "district": "Innere Stadt", "street": null},
       "coordinates": null, "images": [], "contact": null,
       "propertyType": null, "subType": null, "heatingType": null, "condition": null,
       "energyCertificate": null, "features": [], "operatingCosts": null, "status": "active"}
    </script>`;
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/77777/test',
      'derstandard',
      2,
    );
    expect(result.externalId).toBe('77777');
    expect(result.payload.priceRaw).toBeNull();
    expect(result.payload.livingAreaRaw).toBeNull();
    expect(result.payload.roomsRaw).toBeNull();
    expect(result.payload.contactName).toBeNull();
    expect(result.payload.districtRaw).toBe('1. Bezirk');
  });
});

describe('Detail page parsing — listing status', () => {
  // The parser used to report "unknown" on every layout. Normalization stored that as the unknown
  // status, which the app's listing list and alert matching skip, so no listing from this source
  // ever showed.
  it('marks a parsed listing active on every layout', () => {
    const url = 'https://immobilien.derstandard.at/detail/90000001';
    const embedded =
      '<script type="application/json" id="listing-detail-data">' +
      '{"id": 90000001, "title": "Test"}</script>';

    for (const html of [
      loadFixture('detail-jsonld.html'),
      loadFixture('detail-page.html'),
      embedded,
    ]) {
      const result = parseDetailPage(html, url, 'derstandard', 3);
      expect(result.extractionStatus).toBe('captured');
      expect(result.payload.statusRaw).toBe('active');
    }
  });
});

describe('Detail page parsing — failure cases', () => {
  it('handles parse failure gracefully', () => {
    const html = '<html><body>Empty page</body></html>';
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/99999/test',
      'derstandard',
      2,
    );
    expect(result.extractionStatus).toBe('parse_failed');
    expect(result.payload.standardId).toBe('99999');
    expect(result.payload.operationTypeRaw).toBeNull();
    expect(result.payload.images).toEqual([]);
  });

  it('extracts ID from URL when detail data parse fails', () => {
    const html = '<html><body>Broken</body></html>';
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/12345/some-slug',
      'derstandard',
      2,
    );
    expect(result.externalId).toBe('12345');
    expect(result.payload.standardId).toBe('12345');
  });

  it('falls back to DOM when JSON is malformed', () => {
    const html = `
      <html><body>
      <h1>Fallback Title</h1>
      <div class="price-section"><span>Kaufpreis</span><span>\u20AC 300.000</span></div>
      <script type="application/json" id="listing-detail-data">
        {INVALID JSON HERE}
      </script>
      </body></html>`;
    const result = parseDetailPage(
      html,
      'https://immobilien.derstandard.at/detail/88888/test',
      'derstandard',
      2,
    );
    expect(result.extractionStatus).toBe('captured');
    expect(result.payload.titleRaw).toBe('Fallback Title');
    expect(result.payload.priceRaw).toBe('300000');
  });
});

describe('Availability detection', () => {
  it('gives no status for an old-layout page, which carries no JSON-LD', () => {
    expect(detectDetailAvailability(loadFixture('detail-page.html')).status).toBe('unknown');
  });

  it('reads gone and sold notices from the title and h1 only', () => {
    const teasers = '<aside class="similar-listings"><p>Kaufpreis € 300.000</p></aside>';
    const page = (title: string, h1: string): string =>
      `<html><head><title>${title}</title></head><body><h1>${h1}</h1>${teasers}</body></html>`;
    const status = (html: string): string => detectDetailAvailability(html).status;

    // A gone page still shows similar listings with their prices.
    const gone = loadFixture('detail-sold.html').replace('</body>', `${teasers}</body>`);
    expect(status(gone)).toBe('not_found');
    expect(status(page('Verkauft: 3-Zimmer-Wohnung', 'Verkauft'))).toBe('sold');
    expect(status(page('Wohnung, bereits vermietet', 'Wohnung'))).toBe('rented');
    expect(status(page('Wohnung kaufen in Wien', '★ Reserviert'))).toBe('reserved');
    // Inside a title the word describes the flat.
    expect(status(page('Anlegerwohnung, vermietet', 'Anlegerwohnung, vermietet'))).toBe('unknown');

    // The listing's JSON-LD outweighs a notice elsewhere on the page.
    const live = loadFixture('detail-jsonld.html').replace(
      '</main>',
      '<p>Anzeige nicht mehr verfügbar</p><p>Verkauft</p></main>',
    );
    expect(status(live)).toBe('available');
  });

  it('detects removed listing from error page text', () => {
    const html = loadFixture('detail-sold.html');
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('not_found');
  });

  it('detects sold status from embedded data', () => {
    const html = `<script type="application/json" id="listing-detail-data">
      {"id": 123, "title": "Test", "description": null, "price": 100000, "livingArea": 50,
       "usableArea": null, "rooms": 2, "floor": 1, "yearBuilt": null,
       "address": {"postalCode": "1010", "city": "Wien", "district": "Innere Stadt", "street": null},
       "coordinates": null, "images": [], "contact": null,
       "propertyType": "Wohnung", "subType": null, "heatingType": null, "condition": null,
       "energyCertificate": null, "features": [], "operatingCosts": null, "status": "sold"}
    </script>`;
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('sold');
  });

  it('detects reserved status', () => {
    const html = `<script type="application/json" id="listing-detail-data">
      {"id": 456, "title": "Reserved", "description": null, "price": null, "livingArea": null,
       "usableArea": null, "rooms": null, "floor": null, "yearBuilt": null,
       "address": {"postalCode": "1010", "city": "Wien", "district": "Innere Stadt", "street": null},
       "coordinates": null, "images": [], "contact": null,
       "propertyType": null, "subType": null, "heatingType": null, "condition": null,
       "energyCertificate": null, "features": [], "operatingCosts": null, "status": "reserved"}
    </script>`;
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('reserved');
  });

  it('detects blocked page', () => {
    const html = '<html><head><title>Just a moment...</title></head><body></body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('blocked');
  });

  it('does not report a page that loads reCAPTCHA as blocked', () => {
    const html =
      '<html><head><title>Wohnung kaufen in Wien</title>' +
      '<script src="https://www.google.com/recaptcha/api.js" async></script></head>' +
      '<body><p>Kontaktformular</p></body></html>';
    expect(detectDetailAvailability(html).status).toBe('unknown');
  });

  it('returns unknown for unrecognizable page', () => {
    const html = '<html><body>Something else entirely</body></html>';
    const status = detectDetailAvailability(html);
    expect(status.status).toBe('unknown');
  });
});
