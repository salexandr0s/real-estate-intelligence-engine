# Der Standard access

Der Standard and [RE/MAX](remax-wohnnet.md) are paused pending authorization. The GitHub Actions canary checks Willhaben, ImmoScout24, Wohnnet and FindMyHome. Keep both paused sources out of live tests while reviewing access. Offline parser fixtures remain available.

## What happened

On January 1, 2027, Der Standard refused [the second detail](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/53203938412/job/164757188054) and later [the third detail](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/53204662504/job/164759471101) with HTTP 403. [A third check](https://github.com/salexandr0s/real-estate-intelligence-engine/actions/runs/53206883082/job/164766536774) loaded only public HTML, one page per minute. The Vienna search found 26 listings and the first detail returned 403 before parsing. The provider gave no reason. A refusal says nothing about whether a listing is still available.

## Authorized options

1. **Request a licensed feed.** Contact the [real estate team](https://about.derstandard.at/kontakt/) at `immo@derstandard.at` and the licensing team at `legal@derstandard.at`. Ask whether ImmoRadar can join a distribution agreement for Vienna apartment sales. The [sales terms](https://sales.derstandard.at/rechtstext/allgemeine-geschaeftsbedingungen-sales/) describe publication through partners. The [commercial service](https://sales.derstandard.at/salesimmobilien/fuer-inserenten/immobilien-service-fuer-gewerbliche-anbieter/) mentions metasearch distribution. Neither page documents a public outbound listings API or grants access to ImmoRadar.
2. **If a feed is unavailable, request written permission for a defined integration.** [Section VI of the publisher's terms](https://about.derstandard.at/agb/) limits automated access to what robots.txt expressly permits or the publisher approves in writing. It separately reserves commercial data mining and requires a written license for specified uses including retrieval and recommendations. Ask for the approved endpoints, client identification, schedule, test environment and permitted uses. Stop on refusals.
3. **Obtain data directly from participating agencies.** Request a licensed export of their own inventory. The [advertiser interface](https://sales.derstandard.at/salesimmobilien/salesimmobilien-online/immobilien-inserieren/) imports OpenImmo data into Der Standard. An agency export would be a separate source with its own coverage, rights and identifiers. Keep the existing disabled integrations paused.

For any agreement, document permission for storage, historical price analysis, scoring and alerts. Specify allowed fields, media and contact restrictions, attribution, retention, deletion and request limits. Confirm stable IDs, partial versus complete exports and explicit withdrawal signals. Test duplicates, reappearances and incomplete batches offline before enabling a new path. Never infer withdrawal from an incomplete export.

## Verify the pause

New databases start with both sources inactive and legally disabled. Migrations 032 and 033 apply that state to existing RE/MAX and Der Standard rows still marked `review_required`. They preserve explicit approvals, prior legal pauses and other source settings. Use the normal migration process on the target installation. Publishing images alone does not migrate a running database. Avoid reseeding a populated database.

```sql
SELECT code, is_active, legal_status, config->>'disabledReason' AS reason
FROM sources
WHERE code IN ('derstandard', 'remax')
ORDER BY code;
```

Expect two rows with `is_active = false` and `legal_status = 'disabled'`. Investigate any other result against the installation's access records. Individual and bulk resume cannot override this pause. Pending document jobs can read cached files but must leave missing files pending without network access.

Before any restart, record the written scope and review the specific source settings, diagnostics and workflow changes together. Approval for a feed does not grant browser access or authorize the other paused source.
