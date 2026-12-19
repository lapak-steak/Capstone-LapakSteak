exports.up = (pgm) => {
  pgm.sql(`
    -- =========================================================================
    -- 1. Perluas ai_recommendations_history untuk Mode 1 (xai_finance) & Mode 3 (xai_timeseries)
    -- =========================================================================
    ALTER TABLE ai_recommendations_history
      DROP CONSTRAINT IF EXISTS chk_ai_history_request_type;

    ALTER TABLE ai_recommendations_history
      ADD CONSTRAINT chk_ai_history_request_type
      CHECK (request_type IN ('prediction', 'xai_recap', 'ocr', 'xai_finance', 'xai_timeseries'));

    CREATE INDEX IF NOT EXISTS idx_ai_history_cache_lookup
      ON ai_recommendations_history (request_type, (input_payload->>'cache_key'), created_at DESC)
      WHERE is_valid = true AND status = 'succeeded';

    -- =========================================================================
    -- 2. Tiga Semantic Views berbasis zona waktu Asia/Makassar (WITA)
    -- =========================================================================
    CREATE OR REPLACE VIEW v_daily_financial_summary AS
    SELECT
      (recorded_at AT TIME ZONE 'Asia/Makassar')::date AS wita_date,
      type,
      category,
      payment_method,
      source,
      COUNT(*)::int AS tx_count,
      ROUND(COALESCE(SUM(amount), 0), 2) AS total_amount,
      ROUND(COALESCE(AVG(amount), 0), 2) AS avg_amount
    FROM financial_records
    GROUP BY
      (recorded_at AT TIME ZONE 'Asia/Makassar')::date,
      type,
      category,
      payment_method,
      source;

    CREATE OR REPLACE VIEW v_daily_stock_flow AS
    SELECT
      (m.created_at AT TIME ZONE 'Asia/Makassar')::date AS wita_date,
      i.id AS ingredient_id,
      i.name AS ingredient_name,
      i.category,
      i.base_unit,
      ROUND(COALESCE(SUM(CASE WHEN m.type = 'in' THEN m.qty ELSE 0 END), 0), 3) AS in_qty,
      ROUND(COALESCE(SUM(CASE WHEN m.type = 'used' THEN m.qty ELSE 0 END), 0), 3) AS used_qty,
      ROUND(COALESCE(SUM(CASE WHEN m.type = 'wasted' THEN m.qty ELSE 0 END), 0), 3) AS wasted_qty,
      ROUND(
        COALESCE(SUM(CASE WHEN m.type = 'in' THEN m.qty * COALESCE(sb.unit_cost, i.default_unit_cost, 0) ELSE 0 END), 0),
        2
      ) AS in_value_rp,
      ROUND(
        COALESCE(SUM(CASE WHEN m.type = 'used' THEN m.qty * COALESCE(sb.unit_cost, i.default_unit_cost, 0) ELSE 0 END), 0),
        2
      ) AS used_value_rp,
      ROUND(
        COALESCE(SUM(CASE WHEN m.type = 'wasted' THEN m.qty * COALESCE(sb.unit_cost, i.default_unit_cost, 0) ELSE 0 END), 0),
        2
      ) AS wasted_value_rp,
      BOOL_OR(sb.unit_cost IS NULL AND i.default_unit_cost IS NULL) AS has_missing_unit_cost
    FROM stock_mutations m
    INNER JOIN ingredients i ON i.id = m.ingredient_id
    LEFT JOIN stock_batches sb ON sb.id = m.batch_id
    GROUP BY
      (m.created_at AT TIME ZONE 'Asia/Makassar')::date,
      i.id,
      i.name,
      i.category,
      i.base_unit;

    CREATE OR REPLACE VIEW v_daily_menu_sales AS
    SELECT
      (ct.created_at AT TIME ZONE 'Asia/Makassar')::date AS wita_date,
      m.id AS menu_id,
      m.name AS menu_name,
      m.category AS menu_category,
      ct.service_type,
      COUNT(DISTINCT ct.id)::int AS tx_count,
      COALESCE(SUM(cti.portions), 0)::int AS total_portions,
      ROUND(COALESCE(SUM(cti.subtotal), 0), 2) AS total_revenue
    FROM cashier_transactions ct
    INNER JOIN cashier_transaction_items cti ON cti.transaction_id = ct.id
    INNER JOIN menus m ON m.id = cti.menu_id
    GROUP BY
      (ct.created_at AT TIME ZONE 'Asia/Makassar')::date,
      m.id,
      m.name,
      m.category,
      ct.service_type;

    -- =========================================================================
    -- 3. Role READ-ONLY khusus FastAPI Mode 3 (hanya SELECT pada 3 Semantic Views)
    -- =========================================================================
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lapak_ai_readonly') THEN
        CREATE ROLE lapak_ai_readonly LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER;
      END IF;
    END
    $$;

    ALTER ROLE lapak_ai_readonly SET default_transaction_read_only = on;
    ALTER ROLE lapak_ai_readonly SET statement_timeout = '3000ms';

    GRANT USAGE ON SCHEMA public TO lapak_ai_readonly;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM lapak_ai_readonly;
    GRANT SELECT ON v_daily_financial_summary, v_daily_stock_flow, v_daily_menu_sales TO lapak_ai_readonly;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE ALL ON v_daily_financial_summary, v_daily_stock_flow, v_daily_menu_sales FROM lapak_ai_readonly;
    REVOKE USAGE ON SCHEMA public FROM lapak_ai_readonly;
    DROP VIEW IF EXISTS v_daily_menu_sales;
    DROP VIEW IF EXISTS v_daily_stock_flow;
    DROP VIEW IF EXISTS v_daily_financial_summary;
    DROP INDEX IF EXISTS idx_ai_history_cache_lookup;
    ALTER TABLE ai_recommendations_history
      DROP CONSTRAINT IF EXISTS chk_ai_history_request_type;
    ALTER TABLE ai_recommendations_history
      ADD CONSTRAINT chk_ai_history_request_type
      CHECK (request_type IN ('prediction', 'xai_recap', 'ocr'));
  `);
};
