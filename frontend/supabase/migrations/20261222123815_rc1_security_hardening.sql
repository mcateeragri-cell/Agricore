-- AgriCore 2.0 RC1
-- Production security hardening
-- DO NOT remove existing restrictive tenant/branch RLS policies.

BEGIN;

-- ============================================================
-- 1. PRIVILEGED BUSINESS FUNCTIONS
-- These SECURITY DEFINER functions must never be callable by anon.
-- Application server/service_role remains permitted.
-- ============================================================

REVOKE ALL ON FUNCTION public.agricore_create_parts_counter_sale(
  uuid, uuid, uuid, uuid, text, text, text, text,
  text, text, boolean, text, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_create_parts_counter_sale(
  uuid, uuid, uuid, uuid, text, text, text, text,
  text, text, boolean, text, jsonb
) TO service_role;


REVOKE ALL ON FUNCTION public.agricore_invoice_reserved_parts_quote(
  uuid, uuid, uuid, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_invoice_reserved_parts_quote(
  uuid, uuid, uuid, text
) TO service_role;


REVOKE ALL ON FUNCTION public.agricore_reserve_parts_quote(
  uuid, uuid, uuid, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_reserve_parts_quote(
  uuid, uuid, uuid, uuid
) TO service_role;


REVOKE ALL ON FUNCTION public.agricore_release_parts_quote(
  uuid, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_release_parts_quote(
  uuid, uuid
) TO service_role;


REVOKE ALL ON FUNCTION public.agricore_transfer_depot_stock(
  uuid, uuid, uuid, uuid, numeric, text, text, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_transfer_depot_stock(
  uuid, uuid, uuid, uuid, numeric, text, text, uuid
) TO service_role;


-- Permanent job deletion is privileged.
REVOKE ALL ON FUNCTION public.agricore_delete_job(
  uuid, uuid, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agricore_delete_job(
  uuid, uuid, uuid
) TO service_role;


-- ============================================================
-- 2. INTERNAL STOCK MAINTENANCE FUNCTIONS
-- These are implementation functions/triggers, not public APIs.
-- ============================================================

REVOKE ALL ON FUNCTION public.agricore_refresh_branch_reserved(
  uuid, uuid, uuid
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.agricore_refresh_stock_company_total(
  uuid
) FROM PUBLIC, anon;


-- ============================================================
-- 3. ATLAS
-- Queue processing remains service-role only.
-- ============================================================

REVOKE ALL ON FUNCTION public.atlas_claim_queue(
  integer, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.atlas_claim_queue(
  integer, uuid
) TO service_role;

REVOKE ALL ON FUNCTION public.atlas_requeue_stale_tasks()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.atlas_requeue_stale_tasks()
TO service_role;


COMMIT;

