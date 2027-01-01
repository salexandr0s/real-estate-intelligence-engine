import type { DetailCapture, SourceAvailability } from '@immoradar/contracts';
import { headlineNotices, headlineText, isChallengePage } from '@immoradar/scraper-core';
import type { WohnnetDetailDTO, JsonLdProduct, JsonLdListing, WohnnetDataLayer } from './dto.js';
import { extractIdFromUrl } from './discovery.js';

/**
 * Wohnnet puts the offer on Product and the floor area, address and provider on
 * RealEstateListing. Older captures have a standalone Product and a dataLayer.
 */

export function parseDetailPage(
  html: string,
  url: string,
  sourceCode: string,
  parserVersion: number,
): DetailCapture<WohnnetDetailDTO> {
  const detail = inspectDetail(html, url);
  if (detail.status !== 'available') {
    return buildFailedCapture(url, sourceCode, parserVersion, detail.status);
  }
  const { jsonLd, listing, dataLayer, wohnnetId, titleRaw, priceRaw } = detail;
  if (!titleRaw || !wohnnetId) {
    return buildFailedCapture(url, sourceCode, parserVersion, 'unknown');
  }

  // -- Description: JSON-LD > HTML paragraph
  const descriptionRaw =
    (typeof jsonLd?.description === 'string' ? stripHtml(jsonLd.description) : null) ??
    extractHtmlDescription(html);

  // Keep machine-readable areas numeric. A string like "63.125" denotes 63,125 m² in Austria.
  const size = listing?.floorSize;
  const graphArea = size?.unitCode === 'MTK' ? scalar(size.value) : null;
  const livingAreaRaw =
    (graphArea && /^\d+(?:[.,]\d+)?$/.test(graphArea)
      ? Number(graphArea.replace(',', '.'))
      : null) ??
    normalizeDecimal(dataLayer?.['dL-flaeche'] ?? null) ??
    extractEckdatenValue(html, 'Wohnfl');

  // The detail summary reads "Wohnung | Kauf | 1210 Wien, Floridsdorf | 2 Zimmer | …".
  const summary = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1];
  const facts = summary?.match(/^([^|]+?)\s*\|\s*(Kauf|Miete)\s*\|/i);
  const roomsRaw =
    dataLayer?.['dL-zimmer'] ??
    extractEckdatenValue(html, 'Zimmer') ??
    summary?.match(/\|\s*([\d.,]+)\s+Zimmer\b/i)?.[1] ??
    null;
  const propertyTypeRaw =
    dataLayer?.['dL-objektart'] ?? extractEckdatenValue(html, 'Objekttyp') ?? facts?.[1] ?? null;

  // -- Operation type: dataLayer dL-angebot > URL heuristic
  const angebot = dataLayer?.['dL-angebot'] ?? facts?.[2];
  const operationTypeRaw = mapOperationType(angebot ?? null, url);

  // -- Location: dataLayer Region4.Name ("1050 Wien, Margareten")
  const regionName = scalar(listing?.address?.addressRegion) ?? dataLayer?.['Region4.Name'] ?? null;
  const region = parseRegionName(regionName);
  const { cityRaw, districtRaw } = region;
  const postalCodeRaw = region.postalCodeRaw ?? scalar(listing?.address?.postalCode);

  // -- Address from HTML
  const addressRaw = extractHtmlAddress(html);
  const streetRaw = extractStreetFromAddress(addressRaw);

  // -- Floor, year built, condition, heating from Eckdaten table
  const floorRaw = extractEckdatenValue(html, 'Stockwerk') ?? extractEckdatenValue(html, 'Stock');
  const yearBuiltRaw = extractEckdatenValue(html, 'Baujahr');
  const conditionRaw = extractEckdatenValue(html, 'Zustand');
  const heatingTypeRaw = extractEckdatenValue(html, 'Heizung');
  const operatingCostRaw = extractEckdatenValue(html, 'Betriebskosten');
  const commissionRaw = extractEckdatenValue(html, 'Provision');

  // -- Energy certificate from dedicated section
  const energyCertificateRaw = extractEnergyClass(html);

  // -- Features from <li> items (Balkon, Terrasse, etc.)
  const balconyAreaRaw = extractFeatureArea(html, 'Balkon');
  const terraceAreaRaw = extractFeatureArea(html, 'Terrasse');
  const gardenAreaRaw = extractFeatureArea(html, 'Garten');

  // -- Images from gallery
  const images = extractImages(html, jsonLd);

  // -- Broker from JSON-LD brand or HTML contact section
  const brokerCompany =
    scalar(jsonLd?.brand?.name) ?? scalar(listing?.provider?.name) ?? extractBrokerName(html);

  // -- Coordinates from map element
  const { lat, lon } = extractCoordinates(html);

  // -- Contact info from HTML
  const contactPhone = extractContactField(html, 'phone');
  const contactEmail = extractContactField(html, 'envelope');
  const contactName = extractContactName(html);

  // -- Build attributes map from all sources
  const attributesRaw: Record<string, unknown> = {};
  if (roomsRaw) attributesRaw['numberOfRooms'] = roomsRaw;
  if (yearBuiltRaw) attributesRaw['yearBuilt'] = yearBuiltRaw;
  if (priceRaw) attributesRaw['price'] = priceRaw;
  if (propertyTypeRaw) attributesRaw['propertyType'] = propertyTypeRaw;
  if (angebot) attributesRaw['angebot'] = angebot;
  if (contactPhone) attributesRaw['contactPhone'] = contactPhone;
  if (contactEmail) attributesRaw['contactEmail'] = contactEmail;
  if (contactName) attributesRaw['contactName'] = contactName;
  if (energyCertificateRaw) attributesRaw['energyClass'] = energyCertificateRaw;

  const payload: WohnnetDetailDTO = {
    wohnnetId,
    titleRaw,
    descriptionRaw,
    priceRaw,
    livingAreaRaw,
    usableAreaRaw: null,
    roomsRaw,
    addressRaw,
    postalCodeRaw,
    districtRaw,
    cityRaw,
    federalStateRaw: null,
    streetRaw,
    floorRaw,
    yearBuiltRaw,
    propertyTypeRaw,
    operationTypeRaw,
    statusRaw: 'active',
    heatingTypeRaw,
    conditionRaw,
    energyCertificateRaw,
    balconyAreaRaw,
    terraceAreaRaw: terraceAreaRaw ?? null,
    gardenAreaRaw: gardenAreaRaw ?? null,
    commissionRaw,
    operatingCostRaw,
    reserveFundRaw: null,
    latRaw: lat,
    lonRaw: lon,
    attributesRaw,
    mediaRaw: [],
    images,
    contactName,
    brokerCompany,
    contactEmail,
    contactPhone,
  };

  return {
    sourceCode,
    sourceListingKeyCandidate: wohnnetId,
    externalId: wohnnetId,
    canonicalUrl: url.split('?')[0] ?? url,
    detailUrl: url,
    extractedAt: new Date().toISOString(),
    payload,
    parserVersion,
    extractionStatus: 'captured',
    availabilityStatus: 'available',
  };
}

function buildFailedCapture(
  url: string,
  sourceCode: string,
  parserVersion: number,
  availabilityStatus: SourceAvailability['status'],
): DetailCapture<WohnnetDetailDTO> {
  const id = extractIdFromUrl(url.split(/[?#]/)[0] ?? url);
  return {
    sourceCode,
    sourceListingKeyCandidate: id ?? '',
    externalId: id,
    canonicalUrl: url.split('?')[0] ?? url,
    detailUrl: url,
    extractedAt: new Date().toISOString(),
    payload: {
      wohnnetId: id ?? '',
      titleRaw: null,
      descriptionRaw: null,
      priceRaw: null,
      livingAreaRaw: null,
      usableAreaRaw: null,
      roomsRaw: null,
      addressRaw: null,
      postalCodeRaw: null,
      districtRaw: null,
      cityRaw: null,
      propertyTypeRaw: null,
      operationTypeRaw: null,
      statusRaw: 'unknown',
      attributesRaw: {},
      mediaRaw: [],
      images: [],
      contactName: null,
      brokerCompany: null,
      contactEmail: null,
      contactPhone: null,
    },
    parserVersion,
    extractionStatus: availabilityStatus === 'blocked' ? 'blocked' : 'parse_failed',
    availabilityStatus,
  };
}

export function detectDetailAvailability(html: string, url?: string): SourceAvailability {
  return { status: inspectDetail(html, url).status };
}

interface AvailableDetail {
  status: 'available';
  wohnnetId: string | null;
  titleRaw: string | null;
  priceRaw: string | null;
  jsonLd: JsonLdProduct | null;
  listing: JsonLdListing | null;
  dataLayer: WohnnetDataLayer | null;
}

function inspectDetail(
  html: string,
  url?: string,
): AvailableDetail | Exclude<SourceAvailability, { status: 'available' }> {
  if (isChallengePage(html)) return { status: 'blocked' };

  const requestedId = listingId(url);
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  const pageId = extractRealtyIdVar(html) ?? extractDataIdAttr(html) ?? listingId(canonical);
  if (
    requestedId &&
    ((pageId && pageId !== requestedId) || (canonical && listingId(canonical) !== requestedId))
  ) {
    return { status: 'unknown' };
  }

  const { jsonLd, listing, conflictingId } = extractJsonLd(html, requestedId ?? pageId);
  // A redirect can show a different listing's status even when it omits the canonical link.
  if (conflictingId && !(jsonLd && listing)) return { status: 'unknown' };
  const dataLayer = extractDataLayer(html);
  const offers = Array.isArray(jsonLd?.offers) ? jsonLd.offers : [jsonLd?.offers];
  const states = new Set(offers.map((offer) => scalar(offer?.availability)).filter(Boolean));
  if (states.size > 1) return { status: 'unknown' };
  const [state] = states;
  if (state && !/^https?:\/\/schema\.org\/InStock$/i.test(state)) {
    if (!pageId && !listingId(jsonLd?.url)) return { status: 'unknown' };
    if (/^https?:\/\/schema\.org\/SoldOut$/i.test(state)) return { status: 'sold' };
    if (/^https?:\/\/schema\.org\/Discontinued$/i.test(state)) return { status: 'removed' };
    return { status: 'unknown' };
  }

  // A tenanted flat may say "bereits vermietet" and still be for sale.
  const name = typeof jsonLd?.name === 'string' ? jsonLd.name.trim() : null;
  const priceRaw =
    offers.map((offer) => scalar(offer?.price)).find(Boolean) ?? dataLayer?.['dL-preis'] ?? null;
  if ((name && (listing || state || priceRaw)) || dataLayer?.['dL-preis']) {
    const titleRaw = name || extractHtmlTitle(html);
    if (url && !titleRaw) return { status: 'unknown' };
    return {
      status: 'available',
      wohnnetId: pageId ?? requestedId ?? listingId(jsonLd?.url),
      titleRaw,
      priceRaw,
      jsonLd,
      listing,
      dataLayer,
    };
  }

  const headline = headlineText(html);
  if (
    /\b(?:objekt|immobilie|inserat|angebot|wohnung|anzeige)\s+(?:ist\s+)?nicht\s+mehr\s+verf(?:ü|ue?)gbar\b/i.test(
      headline,
    )
  ) {
    return { status: 'removed' };
  }
  if (/Objekt\s+nicht\s+gefunden/i.test(headline)) return { status: 'not_found' };
  const notices = headlineNotices(headline);
  if (notices.has('sold')) return { status: 'sold' };
  if (notices.has('rented')) return { status: 'rented' };
  if (notices.has('reserved')) return { status: 'reserved' };
  if (/Inserat\s+wurde\s+deaktiviert/i.test(headline)) return { status: 'removed' };

  return { status: 'unknown' };
}

function scalar(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function listingId(url: unknown): string | null {
  if (
    typeof url !== 'string' ||
    !/^(?:https?:\/\/(?:www\.)?wohnnet\.at)?\/immobilien\//i.test(url)
  ) {
    return null;
  }
  return extractIdFromUrl(url.split(/[?#]/)[0] ?? url);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Only join a Product and RealEstateListing for the requested ID. Ignore nested recommendations. */
function extractJsonLd(html: string, expectedId: string | null) {
  let jsonLd: JsonLdProduct | null = null;
  let listing: JsonLdListing | null = null;
  let conflictingId = false;
  const pattern = /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    if (!match[1]) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1]);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const graph = parsed['@graph'];
    const nodes: unknown[] = Array.isArray(graph) ? graph : [parsed];
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      const type = node['@type'];
      if (type !== 'Product' && type !== 'RealEstateListing') continue;
      const url = node['url'] ?? node['@id'];
      const id = listingId(url);
      // Older standalone Products can omit the URL. Graph nodes must identify the listing.
      if ((graph || url) && (!id || (expectedId && expectedId !== id))) {
        conflictingId = true;
        continue;
      }
      if (type === 'Product') {
        const product: JsonLdProduct = node;
        const offers = Array.isArray(product.offers) ? product.offers : [product.offers];
        if (offers.some((o) => o?.url && listingId(o.url) !== (expectedId ?? id))) {
          conflictingId = true;
          continue;
        }
        jsonLd ??= product;
      } else {
        listing ??= node;
      }
    }
  }
  return { jsonLd, listing, conflictingId };
}

// -- Secondary: dataLayer JS variable -----------------------------------------

function extractDataLayer(html: string): WohnnetDataLayer | null {
  // Match: dataLayer = [{ ... }]; (possibly multiline)
  const match = html.match(/dataLayer\s*=\s*\[\s*(\{[\s\S]*?\})\s*\]/);
  if (!match?.[1]) return null;
  try {
    // The dataLayer object uses double-quoted keys and values (valid JSON)
    const parsed: unknown = JSON.parse(match[1]);
    if (isRecord(parsed)) {
      return {
        'dL-angebot': scalar(parsed['dL-angebot']) ?? undefined,
        'dL-flaeche': scalar(parsed['dL-flaeche']) ?? undefined,
        'dL-preis': scalar(parsed['dL-preis']) ?? undefined,
        'dL-zimmer': scalar(parsed['dL-zimmer']) ?? undefined,
        'dL-objektart': scalar(parsed['dL-objektart']) ?? undefined,
        'Region4.Name': scalar(parsed['Region4.Name']) ?? undefined,
      };
    }
  } catch {
    // skip malformed dataLayer
  }
  return null;
}

// -- Tertiary: var realtyId ---------------------------------------------------

function extractRealtyIdVar(html: string): string | null {
  const match = html.match(/var\s+realtyId\s*=\s*(\d+)/);
  return match?.[1] ?? null;
}

// -- HTML data-id attribute ---------------------------------------------------

function extractDataIdAttr(html: string): string | null {
  const match = html.match(/<main[^>]*data-id="(\d+)"/i);
  return match?.[1] ?? null;
}

// -- HTML field extractors ----------------------------------------------------

function extractHtmlTitle(html: string): string | null {
  const match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return match?.[1] ? stripHtml(match[1]).trim() : null;
}

function extractHtmlDescription(html: string): string | null {
  const match = html.match(/realty-description[\s\S]*?<p>([\s\S]*?)<\/p>/i);
  return match?.[1] ? stripHtml(match[1]).trim() : null;
}

function extractHtmlAddress(html: string): string | null {
  const match = html.match(/realty-address[\s\S]*?<span>([\s\S]*?)<\/span>/i);
  return match?.[1]?.trim() ?? null;
}

function extractStreetFromAddress(address: string | null): string | null {
  if (!address) return null;
  // Address format: "Siebenbrunnengasse 44, 1050 Wien, Margareten"
  // Street is the first comma-separated part
  const parts = address.split(',');
  return parts[0]?.trim() ?? null;
}

/**
 * Extract a value from an Eckdaten (key facts) table row.
 * Format: <tr><th>Label</th><td>Value</td></tr>
 */
function extractEckdatenValue(html: string, label: string): string | null {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<th>[^<]*${escapedLabel}[^<]*<\\/th>\\s*<td>([^<]+)<\\/td>`, 'i');
  const match = html.match(pattern);
  return match?.[1]?.trim() ?? null;
}

/**
 * Extract energy class from the energy certificate section.
 * Looks for "Klasse" row value like "B" or "A+".
 */
function extractEnergyClass(html: string): string | null {
  return extractEckdatenValue(html, 'Klasse');
}

/**
 * Extract area for a feature from <li> list items.
 * Format: "Balkon (5,8 m2)" -> "5.8"
 */
function extractFeatureArea(html: string, featureName: string): string | null {
  const escapedName = featureName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<li>[^<]*${escapedName}\\s*\\(\\s*(\\d+[,.]?\\d*)\\s*m`, 'i');
  const match = html.match(pattern);
  if (!match?.[1]) return null;
  return normalizeDecimal(match[1]);
}

/**
 * Extract image URLs from gallery img tags.
 */
function extractImages(html: string, jsonLd: JsonLdProduct | null): string[] {
  const images: string[] = [];
  // Look for images within gallery section
  const galleryMatch = html.match(/realty-gallery[\s\S]*?<\/div>/i);
  if (galleryMatch) {
    const imgPattern = /src="(https:\/\/api\.wohnnet\.at\/v1\/images[^"]*)"/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgPattern.exec(galleryMatch[0])) !== null) {
      if (imgMatch[1]) images.push(imgMatch[1]);
    }
  }
  // Fallback: JSON-LD image
  if (images.length === 0) {
    if (jsonLd?.image) {
      if (typeof jsonLd.image === 'string') {
        images.push(jsonLd.image);
      } else if (Array.isArray(jsonLd.image)) {
        for (const u of jsonLd.image) {
          if (typeof u === 'string') images.push(u);
        }
      }
    }
  }
  return images;
}

/**
 * Extract broker/company name from contact section.
 */
function extractBrokerName(html: string): string | null {
  const match = html.match(/broker-name[\s\S]*?<strong>([\s\S]*?)<\/strong>/i);
  return match?.[1]?.trim() ?? null;
}

/**
 * Extract agent/contact person name from contact section.
 */
function extractContactName(html: string): string | null {
  const match = html.match(/broker-agent[^>]*>([\s\S]*?)<\/p>/i);
  return match?.[1]?.replace(/<[^>]+>/g, '').trim() ?? null;
}

/**
 * Extract coordinates from map element data attributes.
 */
function extractCoordinates(html: string): { lat: string | null; lon: string | null } {
  const latMatch = html.match(/data-lat="([^"]*)"/i);
  const lonMatch = html.match(/data-lon="([^"]*)"/i);
  return {
    lat: latMatch?.[1] ?? null,
    lon: lonMatch?.[1] ?? null,
  };
}

/**
 * Extract phone or email from contact section.
 */
function extractContactField(html: string, iconClass: string): string | null {
  const escapedIcon = iconClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`fa-${escapedIcon}[^<]*<\\/i>\\s*<a[^>]*>([^<]+)<\\/a>`, 'i');
  const match = html.match(pattern);
  return match?.[1]?.trim() ?? null;
}

/**
 * Parse "Region4.Name" value like "1050 Wien, Margareten".
 */
function parseRegionName(regionName: string | null): {
  postalCodeRaw: string | null;
  cityRaw: string | null;
  districtRaw: string | null;
} {
  if (!regionName) return { postalCodeRaw: null, cityRaw: null, districtRaw: null };

  const match = regionName.match(/^(\d{4})\s+(Wien)(?:\s*,\s*(.+))?$/i);
  if (!match) return { postalCodeRaw: null, cityRaw: null, districtRaw: null };

  return {
    postalCodeRaw: match[1] ?? null,
    cityRaw: match[2] ?? null,
    districtRaw: match[3]?.trim() ?? null,
  };
}

// -- Helpers ------------------------------------------------------------------

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalize Austrian decimal format: "65,12" -> "65.12", "1.250,50" -> "1250.50"
 */
function normalizeDecimal(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.includes(',')) {
    return trimmed.replace(/\./g, '').replace(',', '.');
  }
  return trimmed;
}

function mapOperationType(angebot: string | null, url: string): string {
  if (angebot) {
    const lower = angebot.toLowerCase();
    if (lower === 'kauf' || lower === 'eigentum') return 'sale';
    if (lower === 'miete' || lower === 'miet') return 'rent';
  }
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('kauf') || lowerUrl.includes('eigentum')) return 'sale';
  if (lowerUrl.includes('miet') || lowerUrl.includes('miete')) return 'rent';
  return 'sale';
}
