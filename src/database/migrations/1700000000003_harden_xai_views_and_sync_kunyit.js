exports.up = (pgm) => {
  pgm.sql(`
    -- =========================================================================
    -- 1. Hardening 3 Semantic Views -> security_invoker = true (0 Supabase ERROR)
    -- =========================================================================
    REVOKE ALL ON public.v_daily_financial_summary, public.v_daily_stock_flow, public.v_daily_menu_sales FROM PUBLIC;

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public.v_daily_financial_summary, public.v_daily_stock_flow, public.v_daily_menu_sales FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public.v_daily_financial_summary, public.v_daily_stock_flow, public.v_daily_menu_sales FROM authenticated;
      END IF;
    END
    $$;

    ALTER VIEW public.v_daily_financial_summary SET (security_invoker = true);
    ALTER VIEW public.v_daily_stock_flow SET (security_invoker = true);
    ALTER VIEW public.v_daily_menu_sales SET (security_invoker = true);

    -- =========================================================================
    -- 2. Izin SELECT + RLS read-only terbatas pada 7 tabel analitik untuk lapak_ai_readonly
    --    (tabel users, authentications, idempotency_keys tetap 100% tertutup)
    -- =========================================================================
    GRANT SELECT ON
      public.financial_records,
      public.stock_mutations,
      public.ingredients,
      public.stock_batches,
      public.cashier_transactions,
      public.cashier_transaction_items,
      public.menus
    TO lapak_ai_readonly;

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.financial_records;
    CREATE POLICY lapak_ai_readonly_select ON public.financial_records FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.stock_mutations;
    CREATE POLICY lapak_ai_readonly_select ON public.stock_mutations FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.ingredients;
    CREATE POLICY lapak_ai_readonly_select ON public.ingredients FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.stock_batches;
    CREATE POLICY lapak_ai_readonly_select ON public.stock_batches FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.cashier_transactions;
    CREATE POLICY lapak_ai_readonly_select ON public.cashier_transactions FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.cashier_transaction_items;
    CREATE POLICY lapak_ai_readonly_select ON public.cashier_transaction_items FOR SELECT TO lapak_ai_readonly USING (true);

    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.menus;
    CREATE POLICY lapak_ai_readonly_select ON public.menus FOR SELECT TO lapak_ai_readonly USING (true);

    -- =========================================================================
    -- 3. Sinkronisasi satuan B39 Kunyit (DS d1ed708: pcs -> kg)
    -- =========================================================================
    UPDATE public.ingredients
    SET base_unit = 'kg',
        updated_at = NOW()
    WHERE LOWER(name) = 'kunyit'
      AND base_unit = 'pcs';
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.menus;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.cashier_transaction_items;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.cashier_transactions;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.stock_batches;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.ingredients;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.stock_mutations;
    DROP POLICY IF EXISTS lapak_ai_readonly_select ON public.financial_records;

    REVOKE SELECT ON
      public.financial_records,
      public.stock_mutations,
      public.ingredients,
      public.stock_batches,
      public.cashier_transactions,
      public.cashier_transaction_items,
      public.menus
    FROM lapak_ai_readonly;

    ALTER VIEW public.v_daily_financial_summary RESET (security_invoker);
    ALTER VIEW public.v_daily_stock_flow RESET (security_invoker);
    ALTER VIEW public.v_daily_menu_sales RESET (security_invoker);
  `);
};
