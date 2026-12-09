-- =====================================================================================
-- Cross-Employee & Inbound/Outbound Corporate Mailbox RLS + Realtime Publication
-- Allows employees across all KAS Group subsidiaries (HQ, SAF, YAQ, TOP, KAS, DAR)
-- to exchange internal emails and receive external replies at <employee>@kas-erp.com.
-- =====================================================================================

DROP POLICY IF EXISTS "optimal_tenant_isolation_policy" ON public.corporate_internal_mailbox;
DROP POLICY IF EXISTS "corporate_mailbox_cross_employee_policy" ON public.corporate_internal_mailbox;

CREATE POLICY "corporate_mailbox_cross_employee_policy"
ON public.corporate_internal_mailbox
FOR ALL
TO anon, authenticated
USING (
  CASE
    WHEN (SELECT auth.uid()) IS NOT NULL THEN (
      (SELECT public.is_jwt_group_or_hr_admin())
      OR lower(COALESCE(sender_email, '')) = lower(COALESCE((SELECT auth.jwt()) ->> 'email', ''))
      OR (
        split_part(lower(COALESCE(sender_email, '')), '@', 1) <> ''
        AND split_part(lower(COALESCE(sender_email, '')), '@', 1) = split_part(lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')), '@', 1)
      )
      OR EXISTS (
        SELECT 1
        FROM unnest(COALESCE(to_emails, ARRAY[]::text[]) || COALESCE(cc_emails, ARRAY[]::text[])) AS rcpt
        WHERE lower(rcpt) = lower(COALESCE((SELECT auth.jwt()) ->> 'email', ''))
           OR (
             split_part(lower(rcpt), '@', 1) <> ''
             AND split_part(lower(rcpt), '@', 1) = split_part(lower(COALESCE((SELECT auth.jwt()) ->> 'email', '')), '@', 1)
           )
      )
      OR upper(COALESCE(company_id, 'SAF')) = upper((SELECT public.resolve_jwt_company_scope()))
      OR lower(COALESCE(company_id, '')) = ANY (ARRAY['all', 'hq', 'holding'])
    )
    ELSE (
      upper(COALESCE(company_id, 'SAF')) = ANY (ARRAY['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL', 'HQ'])
    )
  END
)
WITH CHECK (
  upper(COALESCE(company_id, 'SAF')) = ANY (ARRAY['SAF', 'YAQ', 'TOP', 'KAS', 'DAR', 'HOLDING', 'ALL', 'HQ'])
);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.corporate_internal_mailbox;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
