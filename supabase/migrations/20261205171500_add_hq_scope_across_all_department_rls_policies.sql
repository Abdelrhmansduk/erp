-- ============================================================================
-- Migration: Add Group HQ ('HQ') Tenant Scope Across All 85+ Department RLS Policies
-- Ensures Group Administration ('HQ') users never hit HTTP 403 Forbidden when
-- creating or updating records across HR, Finance, Recruitment/Musaned, CRM,
-- Custodies, Internal Mailbox, External Agencies, or Cloud KV Store.
-- ============================================================================

DO $mig$
DECLARE
  rec RECORD;
  new_qual TEXT;
  new_check TEXT;
  roles_sql TEXT;
BEGIN
  FOR rec IN
    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (COALESCE(qual, '') ILIKE '%HOLDING%' OR COALESCE(with_check, '') ILIKE '%HOLDING%')
      AND (COALESCE(qual, '') NOT ILIKE '%''HQ''%' OR COALESCE(with_check, '') NOT ILIKE '%''HQ''%')
  LOOP
    new_qual := rec.qual;
    new_check := rec.with_check;

    IF new_qual IS NOT NULL THEN
      -- 1. Expand ARRAY['SAF'...'ALL'] -> include 'HQ'
      new_qual := regexp_replace(
        new_qual,
        'ARRAY\[([^\]]*''ALL''::text)\]',
        'ARRAY[\1, ''HQ''::text]',
        'gi'
      );
      new_qual := regexp_replace(
        new_qual,
        'ARRAY\[([^\]]*''ALL'')\](?!::)',
        'ARRAY[\1, ''HQ'']',
        'gi'
      );
      -- 2. Expand lower(COALESCE(company_id...)) = 'all' -> IN ('all', 'hq', 'holding')
      new_qual := replace(
        new_qual,
        '= ''all''::text',
        '= ANY (ARRAY[''all''::text, ''hq''::text, ''holding''::text])'
      );
    END IF;

    IF new_check IS NOT NULL THEN
      new_check := regexp_replace(
        new_check,
        'ARRAY\[([^\]]*''ALL''::text)\]',
        'ARRAY[\1, ''HQ''::text]',
        'gi'
      );
      new_check := regexp_replace(
        new_check,
        'ARRAY\[([^\]]*''ALL'')\](?!::)',
        'ARRAY[\1, ''HQ'']',
        'gi'
      );
      new_check := replace(
        new_check,
        '= ''all''::text',
        '= ANY (ARRAY[''all''::text, ''hq''::text, ''holding''::text])'
      );
    END IF;

    SELECT string_agg(quote_ident(r), ', ') INTO roles_sql FROM unnest(rec.roles) AS r;
    IF roles_sql IS NULL OR roles_sql = '' THEN
      roles_sql := 'PUBLIC';
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', rec.policyname, rec.schemaname, rec.tablename);

    IF rec.cmd = 'SELECT' THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS %s FOR SELECT TO %s USING (%s)',
        rec.policyname, rec.schemaname, rec.tablename, rec.permissive, roles_sql, new_qual
      );
    ELSIF rec.cmd = 'INSERT' THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS %s FOR INSERT TO %s WITH CHECK (%s)',
        rec.policyname, rec.schemaname, rec.tablename, rec.permissive, roles_sql, COALESCE(new_check, new_qual)
      );
    ELSIF rec.cmd = 'DELETE' THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS %s FOR DELETE TO %s USING (%s)',
        rec.policyname, rec.schemaname, rec.tablename, rec.permissive, roles_sql, new_qual
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s USING (%s) WITH CHECK (%s)',
        rec.policyname, rec.schemaname, rec.tablename, rec.permissive, rec.cmd, roles_sql,
        COALESCE(new_qual, 'true'), COALESCE(new_check, new_qual, 'true')
      );
    END IF;
  END LOOP;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$mig$;
