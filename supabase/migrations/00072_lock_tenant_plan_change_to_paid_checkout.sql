-- ============================================================================
-- STOREPILOT — Plan changes are paid-checkout only (no free tenant switch)
-- ─────────────────────────────────────────────────────────────────────────────
-- A regular user (even an org Owner/Admin) must NOT be able to move to a
-- higher-tier plan by simply confirming a switch. Upgrades unlock paid
-- features, so they must go through HarpoonSMS checkout: the new plan is
-- activated only after a verified payment (apply_paid_subscription). Until
-- then the org's current plan and access stay exactly as they are.
--
-- The customer-facing changeOrgPlanAction + Change-plan dialog have been
-- removed from the app. This migration is the matching backend guard:
-- authenticated tenants can no longer call tenant_change_org_plan directly,
-- so a crafted RPC can't bypass the checkout requirement either.
--
-- Manual, no-payment plan changes remain available to PLATFORM ADMINS through
-- their own path (adminSetOrgPlanAction → admin RPCs), which is unaffected.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM PUBLIC;

-- Belt-and-suspenders: even if execute were somehow re-granted, refuse the
-- call for a non-service-role caller with a clear, human message. Platform
-- admins use admin_* RPCs, not this one.
CREATE OR REPLACE FUNCTION public.tenant_change_org_plan(
  p_plan_id uuid,
  p_reason text DEFAULT NULL::text
) RETURNS subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION 'Plan changes must be completed through paid checkout. Please select a plan and complete payment to upgrade.'
    USING ERRCODE = 'insufficient_privilege';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.tenant_change_org_plan(uuid, text) FROM PUBLIC;
