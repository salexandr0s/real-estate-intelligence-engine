# RE/MAX and Wohnnet canary failures

## What happened on December 28 and 29, 2026

Both Actions runs used `330a10d`. The canary reads pages without writing listings to the database.

| Run | RE/MAX | Wohnnet | Other sources |
| --- | --- | --- | --- |
| [Dec 28](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52319892189) | [Challenge on page 1](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52319892189/job/161811648863), 0 items | [20 found, 0/3 captured](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52319892189/job/161811649282) | willhaben, immoscout24 and findmyhome each captured 3/3. derstandard returned HTTP 403. |
| [Dec 29](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52536573921) | [Challenge on page 1](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52536573921/job/162543253177), 0 items | [20 found, 0/3 captured](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/52536573921/job/162543253565) | All four captured 3/3. |

Neither run had downloadable artifacts. The upload step looked for `canary-*.log`, but the script only printed to the console. No saved HTML establishes the exact December markup or challenge provider. The new fixtures are synthetic.

### RE/MAX

Both searches stopped with `soft_anti_bot` before any detail requests. Confidence in the block classification is high. The logs omit the response code. Zero results here say nothing about inventory.

Keep ingestion paused until access is authorized. Parser v4 checks for a challenge before interpreting a heading or cached offer, including a stale sold notice. A heading alone cannot create a listing.

New databases set RE/MAX to inactive with legal status `disabled`. Migration 032 applies the same pause to existing `review_required` rows. It preserves explicit approvals, prior legal pauses and other sources. Neither individual nor bulk resume can activate a legally disabled source. The scheduled canaries and standalone diagnostics omit RE/MAX.

After deployment, check the target database with this read-only query. A paused row should show `is_active = false` and `legal_status = 'disabled'`. Publishing container images does not apply the migration. Avoid running `db:seed` on an existing installation because it overwrites source settings.

```sql
SELECT code, is_active, legal_status, config->>'disabledReason' AS reason
FROM sources WHERE code = 'remax';
```

### Wohnnet

All six samples returned HTTP 200 and matched the discovery key. The key can come from the requested URL. Each missed the detail selector, yielded empty fields and reported `parse_failed` with unknown availability.

Current pages use `#attributes-eckdaten` and `#description-text`. The previous parser expected a standalone Product or listing fields in the data layer. Parser v3 joins Product offers and RealEstateListing facts in the JSON-LD graph by listing ID. It reads rooms and transaction type from the page summary and keeps the old markup paths. Conflicting IDs and generic redirect pages cannot supply availability for the requested listing.

Two local read-only checks on January 1, 2027 each found 20 items and captured three matching details with prices, areas and rooms. The [main-branch canaries](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/53148928584) also passed for Wohnnet and the four other enabled sites.

## Listing status safeguards

The processing worker previously counted failed HTTP 200 parses toward eventual expiry. These cases now have separate outcomes.

- A block, failed parse with no reliable notice, or HTTP 200 “not found” cannot update listing fields, mark a deletion, attach files or count toward expiry. Keep raw evidence when it reaches ingestion.
- A genuine HTTP 404 or 410 can withdraw the requested listing. Ignore suggested properties on the error page. An explicit sale or removal notice can update just the status of an existing listing. A tenant in a property offered for sale does not retire it.
- The command-line crawlers report failed discovery and unusable details. They only report an update when a listing version changed.

Historical listing statuses and previous expiry counters remain untouched. Review any suspected historical change against its original snapshot and later successful sightings before correcting it.

## Authorized RE/MAX access

1. **Ask for a licensed feed first.** [RE/MAX Austria](https://www.remax.at/de/impressum) lists IF Immobilien Franchising GmbH at `info@remax.at` and requires express permission for reuse of site text and imagery. Ask which offices can authorize the Vienna inventory, scheduled access, analytics, raw retention, media and contact fields. Agree on delivery, rate limits and deletion rules in writing.
2. **Check participating offices individually.** If an office uses JUSTIMMO, its administrator can configure an [OpenImmo export](https://api-docs.justimmo.at/feed/ftp) with a listing selection, schedule and limit. Confirm secure delivery and the scope of each office's permission. This option gives no assurance of nationwide coverage. The existing `source-openimmo` HTML adapter is separate from an XML feed.
3. **Keep individual research separate.** [RE/MAX Europe Listings](https://listings.remax.eu/docs) supports Austrian searches and detail lookups. Its [terms](https://listings.remax.eu/terms) restrict use to personal property research and prohibit bulk scraping and rate-limit circumvention. Ask `ai@remax.eu` about licensing if needed. Do not connect this service to the scheduler under the published terms.

Before enabling an approved feed, verify sample records against existing `remax:<id>` keys. Test duplicate deliveries, partial exports, explicit withdrawals and reappearing listings. Treat missing records as unknown until the provider confirms the export is complete and defines what absence means.

## Verification and follow-up

Run `npm run verify` for the adapters, fixture checks for all four other sources, and the worker and ingestion regressions. Use an isolated PostgreSQL and Redis test environment for `npm run test:integration`.

To check Wohnnet without writing listings, run the following command after building the workspaces and installing Playwright Chromium.

```sh
CANARY_REPORT_PATH=canary-wohnnet.log npm run canary -- --source wohnnet --pages 1
```

Check that each sample matches the discovery ID and includes plausible fields. Compare the next scheduled Actions result with the local check before changing production settings. Failed crawl steps now upload a per-source JSON Lines report for 14 days. It records HTTP status when available, redirects, selectors, structured data markers, field presence, key matches and error classes. It omits URLs, listing values, page content and headers. The console remains more detailed.
