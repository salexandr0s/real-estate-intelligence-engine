-- Earlier defaults allowed RE/MAX to run while access was still under review.
-- Leave approved feeds, existing legal pauses and other sources alone.
-- Rollback: Restore the prior RE/MAX settings from the pre-migration row
-- in a compensating migration. Keep access paused until authorized.
SET LOCAL statement_timeout = 0;

UPDATE sources
SET is_active = FALSE,
    legal_status = 'disabled',
    config = jsonb_build_object('disabledReason', 'Awaiting authorization for automated RE/MAX access') || config
WHERE code = 'remax' AND legal_status = 'review_required';
