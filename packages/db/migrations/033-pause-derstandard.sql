-- Pause the former Der Standard default without changing explicit access decisions.
-- Rollback: Restore the prior source settings in a compensating migration
-- only after the provider has authorized access.
SET LOCAL statement_timeout = 0;

UPDATE sources
SET is_active = FALSE,
    legal_status = 'disabled',
    config = jsonb_build_object('disabledReason', 'Awaiting authorization for automated Der Standard access') || config
WHERE code = 'derstandard' AND legal_status = 'review_required';
