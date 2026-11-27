-- ============================================================================
-- STOREPILOT — Fix: resolve_capabilities must be VOLATILE
-- ─────────────────────────────────────────────────────────────────────────────
-- 00039 rewrote resolve_capability() to perform lazy subscription renewal
-- (SELECT ... FOR UPDATE + period advancement) and correctly re-declared it
-- VOLATILE — but the batch wrapper resolve_capabilities() from 00035 was
-- left STABLE. PostgREST executes STABLE functions in READ ONLY
-- transactions, so the moment any subscription needed a lazy transition
-- (e.g. a trial expiring), every bulk capability resolution failed with
-- SQLSTATE 25006: "cannot execute SELECT FOR UPDATE in a read-only
-- transaction" — breaking all capability-gated pages.
--
-- The wrapper inherits its callee's side effects, so it must be VOLATILE.
-- ============================================================================

ALTER FUNCTION public.resolve_capabilities(uuid) VOLATILE;

COMMENT ON FUNCTION public.resolve_capabilities(uuid) IS
  'Batch entitlement resolution for a branch. VOLATILE because resolve_capability() may lazily advance subscription periods (writes).';
