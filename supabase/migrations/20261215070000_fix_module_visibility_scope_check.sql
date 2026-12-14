-- =============================================================================
-- Migration: 20261215070000_fix_module_visibility_scope_check.sql
-- Purpose  :
--   Fix PostgREST HTTP 400 (`23514: violates check constraint
--   "module_visibility_settings_scope_check"`) when saving Department
--   (`DEPT:<dept_id>`), Employee (`EMP:<email>`), Profile (`PROFILE:<email>`),
--   or extended Subsidiary (`EWAA`, `HOSPITALITY`, `EXTERNAL_AGENCIES`)
--   visibility scopes from `ModuleVisibilityManager`.
-- =============================================================================

BEGIN;

ALTER TABLE public.module_visibility_settings
  DROP CONSTRAINT IF EXISTS module_visibility_settings_scope_check;

ALTER TABLE public.module_visibility_settings
  ADD CONSTRAINT module_visibility_settings_scope_check
  CHECK (
    length(btrim(scope)) BETWEEN 2 AND 180
    AND (
      UPPER(btrim(scope)) IN (
        'ALL', 'HOLDING', 'HQ', 'SAF', 'YAQ', 'TOP', 'KAS', 'DAR',
        'SHELTER', 'EWAA', 'HOSPITALITY', 'EXTERNAL_AGENCIES'
      )
      OR btrim(scope) ~* '^(DEPT|EMP|PROFILE|PERSONAL|ROLE):[a-z0-9_.@+-]+$'
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
