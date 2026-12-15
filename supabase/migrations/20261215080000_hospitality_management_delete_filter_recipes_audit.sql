-- =============================================================================
-- Migration: 20261215080000_hospitality_management_delete_filter_recipes_audit.sql
-- Purpose  :
--   1. Controlled Admin Delete & Purge RPCs (`service_role` only):
--      - `hosp_admin_delete_orders`: delete selected orders, purge cancelled
--        orders, or purge unposted test orders while strictly protecting any
--        month whose `hosp_monthly_postings.status = 'posted'`.
--      - `hosp_admin_delete_devices`: delete revoked or unpaired devices
--        (single/bulk or purge all revoked) safely detaching foreign references.
--      - `hosp_admin_reassign_and_delete`: reassign dependent records and
--        cleanly delete stations, categories, locations, or menu items.
--      - `hosp_admin_delete_draft_posting`: cancel/delete a `draft` monthly
--        posting and its linked `DRAFT` ERP journal entry so the period can be
--        recalculated cleanly.
--   2. Operations & Enterprise Productivity RPCs (`service_role` only):
--      - `hosp_admin_seed_default_ingredients`: populate standard Saudi
--        hospitality raw-material recipes (`hosp_item_ingredients`) for menu
--        items so raw-material consumption analytics work out of the box.
--      - `hosp_admin_clone_company_catalog`: 1-click cross-company cloning of
--        categories, menu items, modifiers, ingredients, and promotional slides.
--   3. Maintain zero Supabase Security Advisor 0025 / 0028 / 0029 warnings.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Admin Delete & Purge Orders (with Accounting Period Lock Guard)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_delete_orders(
  p_company_id TEXT,
  p_mode TEXT DEFAULT 'selected',
  p_order_ids UUID[] DEFAULT NULL,
  p_before_date DATE DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company         TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_mode            TEXT := LOWER(TRIM(COALESCE(p_mode, 'selected')));
  v_posted_hit      INT := 0;
  v_deleted_count   INT := 0;
  v_skipped_posted  INT := 0;
  v_target_ids      UUID[];
  v_affected_dates  DATE[];
  v_d               DATE;
  v_max_num         INT;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company
      USING ERRCODE = '42501';
  END IF;

  IF v_mode NOT IN ('selected', 'purge_cancelled', 'purge_unposted_all') THEN
    RAISE EXCEPTION 'hosp: unsupported order delete mode %', v_mode
      USING ERRCODE = '22023';
  END IF;

  IF v_mode = 'selected' THEN
    IF p_order_ids IS NULL OR COALESCE(array_length(p_order_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', TRUE, 'deleted_count', 0, 'skipped_posted_count', 0);
    END IF;

    SELECT count(*)::int
      INTO v_posted_hit
      FROM public.hosp_orders o
      JOIN public.hosp_monthly_postings mp
        ON mp.company_id = o.company_id
       AND mp.period = date_trunc('month', o.business_date)::date
       AND mp.status = 'posted'
     WHERE o.company_id = v_company
       AND o.id = ANY (p_order_ids);

    IF v_posted_hit > 0 THEN
      RAISE EXCEPTION 'hosp: لا يمكن حذف طلبات تدخل ضمن شهر معتمد ماليا في القيود الشهرية'
        USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(array_agg(o.id), ARRAY[]::UUID[]),
           COALESCE(array_agg(DISTINCT o.business_date), ARRAY[]::DATE[])
      INTO v_target_ids, v_affected_dates
      FROM public.hosp_orders o
     WHERE o.company_id = v_company
       AND o.id = ANY (p_order_ids);

  ELSIF v_mode = 'purge_cancelled' THEN
    SELECT count(*)::int
      INTO v_skipped_posted
      FROM public.hosp_orders o
     WHERE o.company_id = v_company
       AND o.status = 'cancelled'
       AND (p_before_date IS NULL OR o.business_date <= p_before_date)
       AND EXISTS (
         SELECT 1
           FROM public.hosp_monthly_postings mp
          WHERE mp.company_id = o.company_id
            AND mp.period = date_trunc('month', o.business_date)::date
            AND mp.status = 'posted'
       );

    SELECT COALESCE(array_agg(o.id), ARRAY[]::UUID[]),
           COALESCE(array_agg(DISTINCT o.business_date), ARRAY[]::DATE[])
      INTO v_target_ids, v_affected_dates
      FROM public.hosp_orders o
     WHERE o.company_id = v_company
       AND o.status = 'cancelled'
       AND (p_before_date IS NULL OR o.business_date <= p_before_date)
       AND NOT EXISTS (
         SELECT 1
           FROM public.hosp_monthly_postings mp
          WHERE mp.company_id = o.company_id
            AND mp.period = date_trunc('month', o.business_date)::date
            AND mp.status = 'posted'
       );

  ELSIF v_mode = 'purge_unposted_all' THEN
    SELECT count(*)::int
      INTO v_skipped_posted
      FROM public.hosp_orders o
     WHERE o.company_id = v_company
       AND (p_before_date IS NULL OR o.business_date <= p_before_date)
       AND EXISTS (
         SELECT 1
           FROM public.hosp_monthly_postings mp
          WHERE mp.company_id = o.company_id
            AND mp.period = date_trunc('month', o.business_date)::date
            AND mp.status = 'posted'
       );

    SELECT COALESCE(array_agg(o.id), ARRAY[]::UUID[]),
           COALESCE(array_agg(DISTINCT o.business_date), ARRAY[]::DATE[])
      INTO v_target_ids, v_affected_dates
      FROM public.hosp_orders o
     WHERE o.company_id = v_company
       AND (p_before_date IS NULL OR o.business_date <= p_before_date)
       AND NOT EXISTS (
         SELECT 1
           FROM public.hosp_monthly_postings mp
          WHERE mp.company_id = o.company_id
            AND mp.period = date_trunc('month', o.business_date)::date
            AND mp.status = 'posted'
       );
  END IF;

  IF COALESCE(array_length(v_target_ids, 1), 0) > 0 THEN
    PERFORM set_config('hosp.internal', 'on', TRUE);
    DELETE FROM public.hosp_orders
     WHERE company_id = v_company
       AND id = ANY (v_target_ids);
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    -- Recalibrate daily counters for affected dates so emptied test days start cleanly at #1
    FOREACH v_d IN ARRAY v_affected_dates LOOP
      SELECT COALESCE(MAX(daily_number), 0)::int
        INTO v_max_num
        FROM public.hosp_orders
       WHERE company_id = v_company
         AND business_date = v_d;

      IF v_max_num = 0 THEN
        DELETE FROM public.hosp_daily_counters
         WHERE company_id = v_company
           AND business_date = v_d;
      ELSE
        UPDATE public.hosp_daily_counters
           SET last_number = v_max_num
         WHERE company_id = v_company
           AND business_date = v_d
           AND last_number > v_max_num;
      END IF;
    END LOOP;

    IF v_mode = 'purge_unposted_all' THEN
      DELETE FROM public.hosp_guest_sessions gs
       WHERE gs.company_id = v_company
         AND gs.ended_at IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.hosp_orders o WHERE o.session_id = gs.id
         );
    END IF;
    PERFORM set_config('hosp.internal', 'off', TRUE);
  END IF;

  PERFORM public.hosp_write_audit(
    v_company,
    'hosp_orders',
    NULL,
    'admin_delete_orders',
    v_mode,
    jsonb_build_object(
      'mode', v_mode,
      'deleted_count', v_deleted_count,
      'skipped_posted_count', v_skipped_posted,
      'before_date', p_before_date
    ),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deleted_count', v_deleted_count,
    'skipped_posted_count', v_skipped_posted
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Admin Force-Delete Revoked / Selected Devices
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_delete_devices(
  p_company_id TEXT,
  p_mode TEXT DEFAULT 'selected',
  p_device_ids UUID[] DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company       TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_mode          TEXT := LOWER(TRIM(COALESCE(p_mode, 'selected')));
  v_target_ids    UUID[];
  v_deleted_count INT := 0;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company
      USING ERRCODE = '42501';
  END IF;

  IF v_mode = 'purge_revoked' THEN
    SELECT COALESCE(array_agg(d.id), ARRAY[]::UUID[])
      INTO v_target_ids
      FROM public.hosp_devices d
     WHERE d.company_id = v_company
       AND (d.revoked_at IS NOT NULL OR d.paired_at IS NULL);
  ELSIF v_mode IN ('selected', 'force_selected') THEN
    IF p_device_ids IS NULL OR COALESCE(array_length(p_device_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('ok', TRUE, 'deleted_count', 0);
    END IF;

    IF v_mode = 'selected' AND EXISTS (
      SELECT 1
        FROM public.hosp_devices d
       WHERE d.company_id = v_company
         AND d.id = ANY (p_device_ids)
         AND d.paired_at IS NOT NULL
         AND d.revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'hosp: يجب إلغاء ربط الجهاز النشط أولا أو اختيار الحذف القسري للأجهزة المحددة'
        USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(array_agg(d.id), ARRAY[]::UUID[])
      INTO v_target_ids
      FROM public.hosp_devices d
     WHERE d.company_id = v_company
       AND d.id = ANY (p_device_ids);
  ELSE
    RAISE EXCEPTION 'hosp: unsupported device delete mode %', v_mode
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(array_length(v_target_ids, 1), 0) > 0 THEN
    PERFORM set_config('hosp.internal', 'on', TRUE);

    DELETE FROM public.hosp_device_secrets WHERE device_id = ANY (v_target_ids);
    DELETE FROM public.hosp_pairing_codes WHERE device_id = ANY (v_target_ids);

    UPDATE public.hosp_orders
       SET source_device_id = NULL
     WHERE company_id = v_company
       AND source_device_id = ANY (v_target_ids);

    UPDATE public.hosp_orders
       SET delivered_by_device_id = NULL
     WHERE company_id = v_company
       AND delivered_by_device_id = ANY (v_target_ids);

    UPDATE public.hosp_guest_sessions
       SET device_id = NULL
     WHERE company_id = v_company
       AND device_id = ANY (v_target_ids);

    DELETE FROM public.hosp_devices
     WHERE company_id = v_company
       AND id = ANY (v_target_ids);
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    PERFORM set_config('hosp.internal', 'off', TRUE);
  END IF;

  PERFORM public.hosp_write_audit(
    v_company,
    'hosp_devices',
    NULL,
    'admin_delete_devices',
    v_mode,
    jsonb_build_object('mode', v_mode, 'deleted_count', v_deleted_count),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object('ok', TRUE, 'deleted_count', v_deleted_count);
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Smart Reassign & Delete for Stations, Categories, Locations, Menu Items
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_reassign_and_delete(
  p_company_id TEXT,
  p_entity TEXT,
  p_source_id UUID,
  p_target_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company     TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_entity      TEXT := LOWER(TRIM(COALESCE(p_entity, '')));
  v_moved_count INT := 0;
  v_open_count  INT := 0;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company
      USING ERRCODE = '42501';
  END IF;

  IF p_source_id IS NULL THEN
    RAISE EXCEPTION 'hosp: source_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_target_id IS NOT NULL AND p_target_id = p_source_id THEN
    RAISE EXCEPTION 'hosp: لا يمكن النقل إلى نفس السجل المراد حذفه' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('hosp.internal', 'on', TRUE);

  IF v_entity = 'station' THEN
    IF NOT EXISTS (SELECT 1 FROM public.hosp_stations WHERE id = p_source_id AND company_id = v_company) THEN
      RAISE EXCEPTION 'hosp: القسم غير موجود' USING ERRCODE = 'P0002';
    END IF;

    SELECT count(*)::int
      INTO v_open_count
      FROM public.hosp_order_items oi
      JOIN public.hosp_orders o ON o.id = oi.order_id
     WHERE oi.station_id = p_source_id
       AND o.status NOT IN ('delivered', 'cancelled');

    IF v_open_count > 0 AND p_target_id IS NULL THEN
      RAISE EXCEPTION 'hosp: يوجد % طلب نشط مرتبط بهذا القسم؛ اختر قسما بديلا للنقل أو أغلق الطلبات أولا', v_open_count
        USING ERRCODE = '22023';
    END IF;

    IF p_target_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.hosp_stations WHERE id = p_target_id AND company_id = v_company) THEN
        RAISE EXCEPTION 'hosp: القسم البديل غير موجود في نفس الشركة' USING ERRCODE = '22023';
      END IF;
      UPDATE public.hosp_menu_items SET station_id = p_target_id WHERE company_id = v_company AND station_id = p_source_id;
      GET DIAGNOSTICS v_moved_count = ROW_COUNT;
      UPDATE public.hosp_order_items SET station_id = p_target_id WHERE company_id = v_company AND station_id = p_source_id;
      UPDATE public.hosp_devices SET station_id = p_target_id WHERE company_id = v_company AND station_id = p_source_id;
    ELSE
      DELETE FROM public.hosp_devices
       WHERE company_id = v_company
         AND station_id = p_source_id
         AND (revoked_at IS NOT NULL OR paired_at IS NULL);
    END IF;

    DELETE FROM public.hosp_stations WHERE id = p_source_id AND company_id = v_company;

  ELSIF v_entity = 'category' THEN
    IF NOT EXISTS (SELECT 1 FROM public.hosp_categories WHERE id = p_source_id AND company_id = v_company) THEN
      RAISE EXCEPTION 'hosp: التصنيف غير موجود' USING ERRCODE = 'P0002';
    END IF;

    IF p_target_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.hosp_categories WHERE id = p_target_id AND company_id = v_company) THEN
        RAISE EXCEPTION 'hosp: التصنيف البديل غير موجود في نفس الشركة' USING ERRCODE = '22023';
      END IF;
      UPDATE public.hosp_menu_items SET category_id = p_target_id WHERE company_id = v_company AND category_id = p_source_id;
      GET DIAGNOSTICS v_moved_count = ROW_COUNT;
    END IF;

    DELETE FROM public.hosp_categories WHERE id = p_source_id AND company_id = v_company;

  ELSIF v_entity = 'location' THEN
    IF NOT EXISTS (SELECT 1 FROM public.hosp_locations WHERE id = p_source_id AND company_id = v_company) THEN
      RAISE EXCEPTION 'hosp: المكان غير موجود' USING ERRCODE = 'P0002';
    END IF;

    IF p_target_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.hosp_locations WHERE id = p_target_id AND company_id = v_company) THEN
        RAISE EXCEPTION 'hosp: المكان البديل غير موجود في نفس الشركة' USING ERRCODE = '22023';
      END IF;
      UPDATE public.hosp_orders SET location_id = p_target_id WHERE company_id = v_company AND location_id = p_source_id;
      GET DIAGNOSTICS v_moved_count = ROW_COUNT;
      UPDATE public.hosp_guest_sessions SET location_id = p_target_id WHERE company_id = v_company AND location_id = p_source_id;
      UPDATE public.hosp_devices SET location_id = p_target_id WHERE company_id = v_company AND location_id = p_source_id;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.hosp_orders WHERE company_id = v_company AND location_id = p_source_id) THEN
        DELETE FROM public.hosp_guest_sessions WHERE company_id = v_company AND location_id = p_source_id;
        DELETE FROM public.hosp_devices
         WHERE company_id = v_company
           AND location_id = p_source_id
           AND (revoked_at IS NOT NULL OR paired_at IS NULL);
      END IF;
    END IF;

    DELETE FROM public.hosp_location_favorites WHERE company_id = v_company AND location_id = p_source_id;
    DELETE FROM public.hosp_locations WHERE id = p_source_id AND company_id = v_company;

  ELSIF v_entity = 'menu_item' THEN
    IF NOT EXISTS (SELECT 1 FROM public.hosp_menu_items WHERE id = p_source_id AND company_id = v_company) THEN
      RAISE EXCEPTION 'hosp: الصنف غير موجود' USING ERRCODE = 'P0002';
    END IF;

    IF p_target_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.hosp_menu_items WHERE id = p_target_id AND company_id = v_company) THEN
        RAISE EXCEPTION 'hosp: الصنف البديل غير موجود في نفس الشركة' USING ERRCODE = '22023';
      END IF;
      UPDATE public.hosp_order_items SET menu_item_id = p_target_id WHERE company_id = v_company AND menu_item_id = p_source_id;
      GET DIAGNOSTICS v_moved_count = ROW_COUNT;
    END IF;

    DELETE FROM public.hosp_location_favorites WHERE company_id = v_company AND menu_item_id = p_source_id;
    DELETE FROM public.hosp_item_ingredients WHERE company_id = v_company AND menu_item_id = p_source_id;
    DELETE FROM public.hosp_menu_items WHERE id = p_source_id AND company_id = v_company;

  ELSE
    PERFORM set_config('hosp.internal', 'off', TRUE);
    RAISE EXCEPTION 'hosp: unsupported entity %', v_entity USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('hosp.internal', 'off', TRUE);

  PERFORM public.hosp_write_audit(
    v_company,
    'hosp_' || v_entity,
    p_source_id,
    'reassign_and_delete',
    NULL,
    jsonb_build_object('entity', v_entity, 'target_id', p_target_id, 'moved_count', v_moved_count),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object('ok', TRUE, 'moved_count', v_moved_count);
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Cancel / Delete Draft Monthly Accounting Posting
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_delete_draft_posting(
  p_posting_id UUID,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_posting    public.hosp_monthly_postings;
  v_erp_status TEXT;
BEGIN
  SELECT * INTO v_posting
    FROM public.hosp_monthly_postings
   WHERE id = p_posting_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'hosp: سجل القيد الشهري غير موجود' USING ERRCODE = 'P0002';
  END IF;

  IF NOT app_rls.hosp_actor_can_manage(v_posting.company_id, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_posting.company_id
      USING ERRCODE = '42501';
  END IF;

  IF v_posting.status = 'posted' THEN
    RAISE EXCEPTION 'hosp: لا يمكن حذف قيد شهري معتمد ومرحل نهائيا' USING ERRCODE = '22023';
  END IF;

  IF v_posting.journal_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'company_journal_entries'
  ) THEN
    EXECUTE 'SELECT UPPER(COALESCE(status, '''')) FROM public.company_journal_entries WHERE id = $1'
      INTO v_erp_status
      USING v_posting.journal_id;

    IF v_erp_status = 'POSTED' THEN
      UPDATE public.hosp_monthly_postings SET status = 'posted' WHERE id = v_posting.id;
      RAISE EXCEPTION 'hosp: تم اعتماد هذا القيد في الأستاذ العام ولا يمكن حذف مسودته'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'company_journal_lines'
    ) THEN
      EXECUTE 'DELETE FROM public.company_journal_lines WHERE journal_entry_id = $1'
        USING v_posting.journal_id;
    END IF;

    EXECUTE 'DELETE FROM public.company_journal_entries WHERE id = $1 AND UPPER(COALESCE(status, ''DRAFT'')) <> ''POSTED'''
      USING v_posting.journal_id;
  END IF;

  DELETE FROM public.hosp_monthly_postings WHERE id = v_posting.id;

  PERFORM public.hosp_write_audit(
    v_posting.company_id,
    'hosp_monthly_postings',
    v_posting.id,
    'delete_draft_monthly_journal',
    NULL,
    jsonb_build_object('period', v_posting.period, 'journal_id', v_posting.journal_id, 'total_cost', v_posting.total_cost),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object('ok', TRUE, 'deleted_period', v_posting.period);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Seed Standard Saudi Hospitality Raw-Material Recipes (BOM)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_seed_default_ingredients(
  p_company_id TEXT,
  p_overwrite BOOLEAN DEFAULT FALSE,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company     TEXT := UPPER(TRIM(COALESCE(p_company_id, '')));
  v_item        RECORD;
  v_added_items INT := 0;
  v_added_rows  INT := 0;
  v_name        TEXT;
BEGIN
  IF NOT app_rls.hosp_actor_can_manage(v_company, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage hospitality for company %', v_company
      USING ERRCODE = '42501';
  END IF;

  FOR v_item IN
    SELECT id, name_ar, COALESCE(name_en, '') AS name_en, COALESCE(icon_key, '') AS icon_key
      FROM public.hosp_menu_items
     WHERE company_id = v_company
       AND archived_at IS NULL
  LOOP
    IF p_overwrite THEN
      DELETE FROM public.hosp_item_ingredients
       WHERE company_id = v_company
         AND menu_item_id = v_item.id;
    ELSIF EXISTS (
      SELECT 1 FROM public.hosp_item_ingredients
       WHERE company_id = v_company AND menu_item_id = v_item.id
    ) THEN
      CONTINUE;
    END IF;

    v_name := LOWER(v_item.name_ar || ' ' || v_item.name_en);

    IF v_item.icon_key = 'saudi_coffee' OR v_name LIKE '%قهوة سعودية%' OR v_name LIKE '%saudi%' OR v_name LIKE '%دلة%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'بن قهوة سعودية شقراء (جم)', 'جم', 12),
        (v_company, v_item.id, 'هيل مطحون فاخر (جم)', 'جم', 3),
        (v_company, v_item.id, 'زعفران أصلي (جم)', 'جم', 0.15),
        (v_company, v_item.id, 'مياه نقية مفلترة (مل)', 'مل', 150);
      v_added_rows := v_added_rows + 4;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%سبانيش%' OR v_name LIKE '%spanish%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'بن إسبريسو مختص (جم)', 'جم', 18),
        (v_company, v_item.id, 'حليب طازج كامل الدسم (مل)', 'مل', 180),
        (v_company, v_item.id, 'حليب مكثف محلى (مل)', 'مل', 25),
        (v_company, v_item.id, 'أكواب وأغطية ضيافة (قطعة)', 'قطعة', 1);
      v_added_rows := v_added_rows + 4;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%لاتيه%' OR v_name LIKE '%كابتشينو%' OR v_name LIKE '%فلات وايت%' OR v_name LIKE '%كورتادو%'
       OR v_name LIKE '%latte%' OR v_name LIKE '%cappuccino%' OR v_name LIKE '%flat white%' OR v_name LIKE '%cortado%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'بن إسبريسو مختص (جم)', 'جم', 18),
        (v_company, v_item.id, 'حليب طازج كامل الدسم (مل)', 'مل', 200),
        (v_company, v_item.id, 'أكواب وأغطية ضيافة (قطعة)', 'قطعة', 1);
      v_added_rows := v_added_rows + 3;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%v60%' OR v_name LIKE '%مقطرة%' OR v_name LIKE '%كولد برو%' OR v_name LIKE '%cold brew%'
       OR v_name LIKE '%إسبريسو%' OR v_name LIKE '%أمريكانو%' OR v_name LIKE '%قهوة اليوم%' OR v_item.icon_key = 'hot_coffee' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'بن إسبريسو مختص (جم)', 'جم', 18),
        (v_company, v_item.id, 'مياه نقية مفلترة (مل)', 'مل', 220),
        (v_company, v_item.id, 'أكواب وأغطية ضيافة (قطعة)', 'قطعة', 1);
      v_added_rows := v_added_rows + 3;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%كرك%' OR v_name LIKE '%karak%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'شاي أحمر فاخر (جم)', 'جم', 5),
        (v_company, v_item.id, 'حليب مبخر للضيافة (مل)', 'مل', 60),
        (v_company, v_item.id, 'هيل مطحون فاخر (جم)', 'جم', 1.5),
        (v_company, v_item.id, 'مياه نقية مفلترة (مل)', 'مل', 160);
      v_added_rows := v_added_rows + 4;
      v_added_items := v_added_items + 1;

    ELSIF v_item.icon_key = 'tea_herbs' OR v_name LIKE '%شاي%' OR v_name LIKE '%نعناع%' OR v_name LIKE '%أعشاب%' OR v_name LIKE '%كركديه%' OR v_name LIKE '%ماتشا%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'شاي وأعشاب طبيعية (جم)', 'جم', 4),
        (v_company, v_item.id, 'نعناع طازج (جم)', 'جم', 5),
        (v_company, v_item.id, 'مياه نقية مفلترة (مل)', 'مل', 220);
      v_added_rows := v_added_rows + 3;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%تمر%' OR v_name LIKE '%خلاص%' OR v_name LIKE '%سكري%' OR v_name LIKE '%dates%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'تمر ضيافة ملكي فاخر (جم)', 'جم', 65),
        (v_company, v_item.id, 'طحينة سائلة للضيافة (جم)', 'جم', 15);
      v_added_rows := v_added_rows + 2;
      v_added_items := v_added_items + 1;

    ELSIF v_name LIKE '%ماء%' OR v_name LIKE '%مياه%' OR v_name LIKE '%water%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'عبوة مياه ضيافة 330 مل (عبوة)', 'عبوة', 1);
      v_added_rows := v_added_rows + 1;
      v_added_items := v_added_items + 1;

    ELSIF v_item.icon_key = 'water_juice' OR v_item.icon_key = 'iced_drink' OR v_name LIKE '%عصير%' OR v_name LIKE '%برتقال%' OR v_name LIKE '%ليمون%' THEN
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'عصير فواكه طازج (مل)', 'مل', 250),
        (v_company, v_item.id, 'أكواب وأغطية ضيافة (قطعة)', 'قطعة', 1);
      v_added_rows := v_added_rows + 2;
      v_added_items := v_added_items + 1;

    ELSE
      INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit) VALUES
        (v_company, v_item.id, 'مخبوزات وضيافة خفيفة (قطعة)', 'قطعة', 1),
        (v_company, v_item.id, 'مناديل وأطباق تقديم (قطعة)', 'قطعة', 2);
      v_added_rows := v_added_rows + 2;
      v_added_items := v_added_items + 1;
    END IF;
  END LOOP;

  PERFORM public.hosp_write_audit(
    v_company,
    'hosp_item_ingredients',
    NULL,
    'seed_default_ingredients',
    NULL,
    jsonb_build_object('added_items', v_added_items, 'added_rows', v_added_rows, 'overwrite', p_overwrite),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object('ok', TRUE, 'added_items', v_added_items, 'added_rows', v_added_rows);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Cross-Company Menu, Ingredients & Promotions Cloner
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hosp_admin_clone_company_catalog(
  p_source_company_id TEXT,
  p_target_company_id TEXT,
  p_include_menu BOOLEAN DEFAULT TRUE,
  p_include_ingredients BOOLEAN DEFAULT TRUE,
  p_include_promos BOOLEAN DEFAULT TRUE,
  p_overwrite_prices BOOLEAN DEFAULT FALSE,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_company TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_src              TEXT := UPPER(TRIM(COALESCE(p_source_company_id, '')));
  v_dst              TEXT := UPPER(TRIM(COALESCE(p_target_company_id, '')));
  v_dst_bar_id       UUID;
  v_dst_kitchen_id   UUID;
  v_cat              RECORD;
  v_dst_cat_id       UUID;
  v_item             RECORD;
  v_dst_item_id      UUID;
  v_dst_station_id   UUID;
  v_grp              RECORD;
  v_dst_grp_id       UUID;
  v_cats_added       INT := 0;
  v_items_added      INT := 0;
  v_items_updated    INT := 0;
  v_ings_added       INT := 0;
  v_promos_copied    INT := 0;
  v_src_promos       JSONB := '[]'::jsonb;
  v_new_promos       JSONB := '[]'::jsonb;
  v_slide            JSONB;
  v_linked_id        UUID;
BEGIN
  IF v_src = '' OR v_dst = '' OR v_src = v_dst THEN
    RAISE EXCEPTION 'hosp: يرجى اختيار شركة مصدر مختلفة عن الشركة الهدف' USING ERRCODE = '22023';
  END IF;

  IF NOT app_rls.hosp_actor_can_manage(v_dst, p_actor_email, p_actor_company) THEN
    RAISE EXCEPTION 'hosp: not allowed to manage target company %', v_dst USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE company_id = v_src)
     OR NOT EXISTS (SELECT 1 FROM public.hosp_company_settings WHERE company_id = v_dst) THEN
    RAISE EXCEPTION 'hosp: company not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_include_menu THEN
    SELECT id INTO v_dst_bar_id
      FROM public.hosp_stations
     WHERE company_id = v_dst AND kind = 'bar' AND archived_at IS NULL
     ORDER BY created_at LIMIT 1;

    IF v_dst_bar_id IS NULL THEN
      INSERT INTO public.hosp_stations (company_id, name, kind, warn_minutes, late_minutes)
      VALUES (v_dst, 'الكوفي بار الرئيسي', 'bar', 5, 10)
      RETURNING id INTO v_dst_bar_id;
    END IF;

    SELECT id INTO v_dst_kitchen_id
      FROM public.hosp_stations
     WHERE company_id = v_dst AND kind = 'kitchen' AND archived_at IS NULL
     ORDER BY created_at LIMIT 1;

    IF v_dst_kitchen_id IS NULL THEN
      INSERT INTO public.hosp_stations (company_id, name, kind, warn_minutes, late_minutes)
      VALUES (v_dst, 'مطبخ الضيافة', 'kitchen', 7, 15)
      RETURNING id INTO v_dst_kitchen_id;
    END IF;

    FOR v_cat IN
      SELECT *
        FROM public.hosp_categories
       WHERE company_id = v_src
         AND archived_at IS NULL
       ORDER BY sort_order, name_ar
    LOOP
      SELECT id INTO v_dst_cat_id
        FROM public.hosp_categories
       WHERE company_id = v_dst
         AND LOWER(TRIM(name_ar)) = LOWER(TRIM(v_cat.name_ar))
         AND archived_at IS NULL
       LIMIT 1;

      IF v_dst_cat_id IS NULL THEN
        INSERT INTO public.hosp_categories (company_id, name_ar, name_en, icon_key, sort_order)
        VALUES (v_dst, v_cat.name_ar, v_cat.name_en, v_cat.icon_key, v_cat.sort_order)
        RETURNING id INTO v_dst_cat_id;
        v_cats_added := v_cats_added + 1;
      END IF;

      FOR v_item IN
        SELECT mi.*, st.kind AS station_kind
          FROM public.hosp_menu_items mi
          LEFT JOIN public.hosp_stations st ON st.id = mi.station_id
         WHERE mi.company_id = v_src
           AND mi.category_id = v_cat.id
           AND mi.archived_at IS NULL
         ORDER BY mi.sort_order, mi.name_ar
      LOOP
        v_dst_station_id := CASE WHEN v_item.station_kind = 'kitchen' THEN v_dst_kitchen_id ELSE v_dst_bar_id END;

        SELECT id INTO v_dst_item_id
          FROM public.hosp_menu_items
         WHERE company_id = v_dst
           AND LOWER(TRIM(name_ar)) = LOWER(TRIM(v_item.name_ar))
           AND archived_at IS NULL
         LIMIT 1;

        IF v_dst_item_id IS NULL THEN
          INSERT INTO public.hosp_menu_items (
            company_id, category_id, station_id, name_ar, name_en, description,
            image_url, icon_key, prep_minutes, unit_cost, is_available, sort_order
          ) VALUES (
            v_dst, v_dst_cat_id, v_dst_station_id, v_item.name_ar, v_item.name_en, v_item.description,
            v_item.image_url, v_item.icon_key, v_item.prep_minutes, v_item.unit_cost, v_item.is_available, v_item.sort_order
          )
          RETURNING id INTO v_dst_item_id;
          v_items_added := v_items_added + 1;

          -- Clone modifier groups & options for newly inserted item
          FOR v_grp IN
            SELECT *
              FROM public.hosp_modifier_groups
             WHERE company_id = v_src
               AND menu_item_id = v_item.id
             ORDER BY sort_order, name_ar
          LOOP
            INSERT INTO public.hosp_modifier_groups (
              company_id, menu_item_id, name_ar, name_en, min_select, max_select, sort_order
            ) VALUES (
              v_dst, v_dst_item_id, v_grp.name_ar, v_grp.name_en, v_grp.min_select, v_grp.max_select, v_grp.sort_order
            )
            RETURNING id INTO v_dst_grp_id;

            INSERT INTO public.hosp_modifiers (
              company_id, group_id, name_ar, name_en, icon_key, extra_cost, is_default, is_available, sort_order
            )
            SELECT
              v_dst, v_dst_grp_id, m.name_ar, m.name_en, m.icon_key, m.extra_cost, m.is_default,
              COALESCE(m.is_available, TRUE), m.sort_order
              FROM public.hosp_modifiers m
             WHERE m.company_id = v_src
               AND m.group_id = v_grp.id
               AND m.archived_at IS NULL;
          END LOOP;
        ELSIF p_overwrite_prices THEN
          UPDATE public.hosp_menu_items
             SET unit_cost = v_item.unit_cost,
                 prep_minutes = v_item.prep_minutes,
                 image_url = COALESCE(v_item.image_url, image_url),
                 icon_key = COALESCE(v_item.icon_key, icon_key),
                 description = COALESCE(v_item.description, description)
           WHERE id = v_dst_item_id;
          v_items_updated := v_items_updated + 1;
        END IF;

        IF p_include_ingredients AND v_dst_item_id IS NOT NULL THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.hosp_item_ingredients
             WHERE company_id = v_dst AND menu_item_id = v_dst_item_id
          ) THEN
            INSERT INTO public.hosp_item_ingredients (company_id, menu_item_id, material_name_ar, unit, qty_per_unit)
            SELECT v_dst, v_dst_item_id, ing.material_name_ar, ing.unit, ing.qty_per_unit
              FROM public.hosp_item_ingredients ing
             WHERE ing.company_id = v_src
               AND ing.menu_item_id = v_item.id;
            GET DIAGNOSTICS v_ings_added = ROW_COUNT;
          END IF;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  IF p_include_promos THEN
    SELECT COALESCE(promo_slides, '[]'::jsonb)
      INTO v_src_promos
      FROM public.hosp_company_settings
     WHERE company_id = v_src;

    IF jsonb_typeof(v_src_promos) = 'array' AND jsonb_array_length(v_src_promos) > 0 THEN
      FOR v_slide IN SELECT * FROM jsonb_array_elements(v_src_promos) LOOP
        v_linked_id := NULL;
        IF COALESCE(v_slide ->> 'linked_item_name_ar', '') <> '' THEN
          SELECT id INTO v_linked_id
            FROM public.hosp_menu_items
           WHERE company_id = v_dst
             AND LOWER(TRIM(name_ar)) = LOWER(TRIM(v_slide ->> 'linked_item_name_ar'))
             AND archived_at IS NULL
           LIMIT 1;
        END IF;

        v_new_promos := v_new_promos || jsonb_build_array(
          v_slide || jsonb_build_object(
            'id', 'promo-' || substr(md5(random()::text || clock_timestamp()::text), 1, 8),
            'linked_menu_item_id', v_linked_id
          )
        );
        v_promos_copied := v_promos_copied + 1;
      END LOOP;

      UPDATE public.hosp_company_settings
         SET promo_slides = v_new_promos
       WHERE company_id = v_dst;
    END IF;
  END IF;

  PERFORM public.hosp_write_audit(
    v_dst,
    'hosp_company_settings',
    NULL,
    'clone_company_catalog',
    v_src,
    jsonb_build_object(
      'source_company_id', v_src,
      'categories_added', v_cats_added,
      'items_added', v_items_added,
      'items_updated', v_items_updated,
      'promos_copied', v_promos_copied
    ),
    NULL,
    NULL,
    p_actor_email
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'categories_added', v_cats_added,
    'items_added', v_items_added,
    'items_updated', v_items_updated,
    'promos_copied', v_promos_copied
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Strict Function Privileges (Zero Advisor 0028 / 0029 Warnings Guaranteed)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname LIKE 'hosp_%'
       AND p.prosecdef = TRUE
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
