import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateOutboundUrl } from '@immoradar/alerts';
import { resetConfig } from '@immoradar/config';
import type { ListingRow, SourceRow } from '@immoradar/contracts';
import {
  buildAllowedDocumentHosts,
  downloadDocument,
  isAcceptedDocumentContentType,
} from './document-worker.js';

vi.mock('@immoradar/alerts', () => ({ validateOutboundUrl: vi.fn() }));

function makeListing(overrides: Partial<ListingRow> = {}): ListingRow {
  return {
    id: 1,
    listingUid: 'listing-uid',
    sourceId: 1,
    sourceCode: 'willhaben',
    sourceListingKey: 'source-key',
    sourceExternalId: null,
    currentRawListingId: 1,
    latestScrapeRunId: 1,
    canonicalUrl: 'https://www.example.com/listing/123',
    operationType: 'sale',
    propertyType: 'apartment',
    propertySubtype: null,
    listingStatus: 'active',
    sourceStatusRaw: null,
    title: 'Listing',
    description: null,
    districtNo: null,
    districtName: null,
    postalCode: null,
    city: 'Vienna',
    federalState: null,
    street: null,
    houseNumber: null,
    addressDisplay: null,
    latitude: null,
    longitude: null,
    geocodePrecision: null,
    geocodeSource: null,
    geocodeUpdatedAt: null,
    crossSourceFingerprint: null,
    listPriceEurCents: null,
    priceFromEurCents: null,
    isProject: false,
    monthlyOperatingCostEurCents: null,
    reserveFundEurCents: null,
    commissionEurCents: null,
    livingAreaSqm: null,
    usableAreaSqm: null,
    balconyAreaSqm: null,
    terraceAreaSqm: null,
    gardenAreaSqm: null,
    rooms: null,
    floorLabel: null,
    floorNumber: null,
    yearBuilt: null,
    conditionCategory: null,
    heatingType: null,
    energyCertificateClass: null,
    contactName: null,
    contactCompany: null,
    contactEmail: null,
    contactPhone: null,
    hasBalcony: null,
    hasTerrace: null,
    hasGarden: null,
    hasElevator: null,
    parkingAvailable: null,
    isFurnished: null,
    pricePerSqmEur: null,
    completenessScore: 0,
    currentScore: null,
    normalizationVersion: 1,
    contentFingerprint: 'fingerprint',
    normalizedPayload: {},
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    firstPublishedAt: null,
    lastPriceChangeAt: null,
    lastContentChangeAt: null,
    lastStatusChangeAt: null,
    lastScoredAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeSource(overrides: Partial<SourceRow> = {}): SourceRow {
  return {
    id: 1,
    code: 'willhaben',
    name: 'Willhaben',
    baseUrl: 'https://www.example.com',
    countryCode: 'AT',
    scrapeMode: 'browser',
    isActive: true,
    healthStatus: 'healthy',
    crawlIntervalMinutes: 30,
    priority: 100,
    rateLimitRpm: 12,
    concurrencyLimit: 1,
    parserVersion: 1,
    legalStatus: 'review_required',
    config: {},
    lastSuccessfulRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('document access after a source pause', () => {
  const url = 'https://www.example.com/plan.png';
  const plan = { url, storageKey: 'plan.png', mimeType: 'image/png', listing: makeListing() };
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'immoradar-document-'));
    vi.stubEnv('ARTIFACTS_DIR', dir);
    resetConfig();
    vi.stubGlobal('fetch', vi.fn());
    vi.mocked(validateOutboundUrl).mockClear();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetConfig();
    await rm(dir, { recursive: true, force: true });
  });

  it.each(['derstandard', 'remax'])('keeps %s offline even on a cache miss', async (code) => {
    const source = makeSource({ code, isActive: false, legalStatus: 'disabled' });
    await expect(downloadDocument({ ...plan, source })).resolves.toBeNull();
    await writeFile(join(dir, plan.storageKey), 'cached');
    const cached = await downloadDocument({ ...plan, source });
    expect(cached?.buffer.toString()).toBe('cached');
    expect(validateOutboundUrl).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('still downloads an approved source’s missing document', async () => {
    const source = makeSource({ legalStatus: 'approved' });
    vi.mocked(validateOutboundUrl).mockResolvedValueOnce({
      ok: true,
      url: new URL(url),
      hostname: 'www.example.com',
    });
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('remote', { headers: { 'content-type': plan.mimeType } }),
    );
    const remote = await downloadDocument({ ...plan, source });
    expect(remote?.buffer.toString()).toBe('remote');
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('buildAllowedDocumentHosts', () => {
  it('includes the canonical host, source base URL host, and allowlisted document hosts', () => {
    const listing = makeListing({
      canonicalUrl: 'https://www.example.com/listing/123',
    });
    const source = makeSource({
      baseUrl: 'https://example.com',
      config: {
        documentHostAllowlist: ['cdn.example.com', 'docs.example.net'],
      },
    });

    expect(buildAllowedDocumentHosts(listing, source)).toEqual([
      'www.example.com',
      'example.com',
      'cdn.example.com',
      'docs.example.net',
    ]);
  });
});

describe('isAcceptedDocumentContentType', () => {
  it('accepts PDFs by mime type', () => {
    expect(isAcceptedDocumentContentType('application/pdf', 'https://example.com/doc')).toBe(true);
  });

  it('accepts images by mime type', () => {
    expect(isAcceptedDocumentContentType('image/png', 'https://example.com/doc')).toBe(true);
  });

  it('accepts missing mime type only for PDF URLs', () => {
    expect(isAcceptedDocumentContentType(null, 'https://example.com/doc.pdf')).toBe(true);
    expect(isAcceptedDocumentContentType(null, 'https://example.com/doc.jpg')).toBe(false);
  });

  it('rejects unsupported content types', () => {
    expect(isAcceptedDocumentContentType('text/html', 'https://example.com/doc')).toBe(false);
  });
});
