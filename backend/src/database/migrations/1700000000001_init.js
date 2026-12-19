exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    -- =========================================================================
    -- 1. USERS (Wajib MVP — Fase F)
    -- =========================================================================
    CREATE TABLE users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username VARCHAR(50) NOT NULL,
      email VARCHAR(120) NULL,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(100) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'staff'
        CONSTRAINT chk_users_role CHECK (role IN ('owner', 'staff')),
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE UNIQUE INDEX uq_users_username_lower ON users (LOWER(username));
    CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL;
    CREATE INDEX idx_users_updated_by ON users (updated_by) WHERE updated_by IS NOT NULL;

    -- =========================================================================
    -- 2. AUTHENTICATIONS (Wajib MVP — Fase F)
    -- =========================================================================
    CREATE TABLE authentications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      token_hash VARCHAR(64) NOT NULL CONSTRAINT uq_authentications_token_hash UNIQUE,
      family_id UUID NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_authentications_expires_after_created CHECK (expires_at > created_at)
    );

    CREATE INDEX idx_authentications_user_id ON authentications (user_id);
    CREATE INDEX idx_authentications_family_id ON authentications (family_id);
    CREATE INDEX idx_authentications_expires_at ON authentications (expires_at);

    -- =========================================================================
    -- 3. IDEMPOTENCY_KEYS (Wajib MVP — Fase F/G/I)
    -- =========================================================================
    CREATE TABLE idempotency_keys (
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      key UUID NOT NULL,
      endpoint VARCHAR(120) NOT NULL,
      request_hash VARCHAR(64) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'processing'
        CONSTRAINT chk_idempotency_keys_status CHECK (status IN ('processing', 'completed')),
      response_status INTEGER NULL,
      response_body JSONB NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (user_id, key),
      CONSTRAINT chk_idempotency_keys_expires_after_created CHECK (expires_at > created_at)
    );

    CREATE INDEX idx_idempotency_keys_expires_at ON idempotency_keys (expires_at);

    -- =========================================================================
    -- 4. INGREDIENTS (Wajib MVP — Fase G; v1.3 +default_unit_cost)
    -- =========================================================================
    CREATE TABLE ingredients (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(100) NOT NULL,
      category VARCHAR(50) NULL,
      base_unit VARCHAR(20) NOT NULL DEFAULT 'kg',
      shelf_life_days INTEGER NOT NULL
        CONSTRAINT chk_ingredients_shelf_life_positive CHECK (shelf_life_days > 0),
      min_stock_threshold NUMERIC(10,3) NOT NULL DEFAULT 0
        CONSTRAINT chk_ingredients_min_stock_non_negative CHECK (min_stock_threshold >= 0),
      default_unit_cost NUMERIC(12,2) NULL
        CONSTRAINT chk_ingredients_default_unit_cost_non_negative CHECK (default_unit_cost >= 0),
      storage_location VARCHAR(50) NULL,
      default_supplier VARCHAR(100) NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE UNIQUE INDEX uq_ingredients_active_name
      ON ingredients (LOWER(name))
      WHERE is_active = true;
    CREATE INDEX idx_ingredients_updated_by
      ON ingredients (updated_by)
      WHERE updated_by IS NOT NULL;

    -- =========================================================================
    -- 5. STOCK_BATCHES (Wajib MVP — Fase G)
    -- =========================================================================
    CREATE TABLE stock_batches (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      initial_qty NUMERIC(10,3) NOT NULL
        CONSTRAINT chk_stock_batches_initial_qty_positive CHECK (initial_qty > 0),
      remaining_qty NUMERIC(10,3) NOT NULL
        CONSTRAINT chk_stock_batches_remaining_range CHECK (remaining_qty >= 0 AND remaining_qty <= initial_qty),
      unit_cost NUMERIC(12,2) NULL
        CONSTRAINT chk_stock_batches_unit_cost_non_negative CHECK (unit_cost >= 0),
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expired_at TIMESTAMPTZ NOT NULL,
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_stock_batches_expired_after_received CHECK (expired_at > received_at),
      CONSTRAINT uq_stock_batches_id_ingredient UNIQUE (id, ingredient_id)
    );

    CREATE INDEX idx_stock_batches_ingredient_id ON stock_batches (ingredient_id);
    CREATE INDEX idx_stock_batches_fifo
      ON stock_batches (ingredient_id, received_at ASC, id ASC)
      WHERE remaining_qty > 0;
    CREATE INDEX idx_stock_batches_expired
      ON stock_batches (expired_at)
      WHERE remaining_qty > 0;
    CREATE INDEX idx_stock_batches_created_by ON stock_batches (created_by);

    -- =========================================================================
    -- 6. STOCK_MUTATIONS (Wajib MVP — Fase G)
    -- =========================================================================
    CREATE TABLE stock_mutations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      batch_id UUID NOT NULL,
      type VARCHAR(20) NOT NULL
        CONSTRAINT chk_stock_mutations_type CHECK (type IN ('in', 'used', 'wasted')),
      qty NUMERIC(10,3) NOT NULL
        CONSTRAINT chk_stock_mutations_qty_positive CHECK (qty > 0),
      source VARCHAR(20) NOT NULL DEFAULT 'manual'
        CONSTRAINT chk_stock_mutations_source CHECK (source IN ('manual', 'cashier', 'ocr')),
      reference_type VARCHAR(50) NULL,
      reference_id UUID NULL,
      notes TEXT NULL,
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT fk_stock_mutations_batch_ingredient
        FOREIGN KEY (batch_id, ingredient_id)
        REFERENCES stock_batches (id, ingredient_id)
        ON DELETE RESTRICT
    );

    CREATE INDEX idx_stock_mutations_ing_created ON stock_mutations (ingredient_id, created_at DESC);
    CREATE INDEX idx_stock_mutations_created ON stock_mutations (created_at DESC);
    CREATE INDEX idx_stock_mutations_batch ON stock_mutations (batch_id, ingredient_id);
    CREATE INDEX idx_stock_mutations_created_by ON stock_mutations (created_by);
    CREATE INDEX idx_stock_mutations_ref
      ON stock_mutations (reference_type, reference_id)
      WHERE reference_id IS NOT NULL;

    -- =========================================================================
    -- 7. AI_RECOMMENDATIONS_HISTORY (Wajib MVP — Fase H)
    -- =========================================================================
    CREATE TABLE ai_recommendations_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      request_type VARCHAR(20) NOT NULL
        CONSTRAINT chk_ai_history_request_type CHECK (request_type IN ('prediction', 'xai_recap', 'ocr')),
      input_payload JSONB NOT NULL,
      response_data JSONB NULL,
      source VARCHAR(30) NULL
        CONSTRAINT chk_ai_history_source CHECK (source IN ('ai_model', 'statistical_fallback')),
      model_name VARCHAR(100) NULL,
      provider VARCHAR(50) NULL,
      prompt_version VARCHAR(30) NULL,
      model_version VARCHAR(50) NULL,
      latency_ms INTEGER NULL
        CONSTRAINT chk_ai_history_latency_non_negative CHECK (latency_ms >= 0),
      guardrail_triggered BOOLEAN NOT NULL DEFAULT false,
      status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CONSTRAINT chk_ai_history_status CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
      error_code VARCHAR(64) NULL,
      completed_at TIMESTAMPTZ NULL,
      is_valid BOOLEAN NOT NULL DEFAULT true,
      invalidated_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX idx_ai_history_user_created ON ai_recommendations_history (user_id, created_at DESC);
    CREATE INDEX idx_ai_history_type_created ON ai_recommendations_history (request_type, created_at DESC);
    CREATE INDEX idx_ai_history_status_created ON ai_recommendations_history (status, created_at DESC);
    CREATE INDEX idx_ai_history_smart_cache
      ON ai_recommendations_history (request_type, created_at DESC)
      WHERE is_valid = true AND status = 'succeeded';

    -- =========================================================================
    -- 8. MENUS (Opsional — Fase I; v1.3 +options JSONB)
    -- =========================================================================
    CREATE TABLE menus (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(100) NOT NULL,
      category VARCHAR(50) NULL,
      price NUMERIC(12,2) NOT NULL
        CONSTRAINT chk_menus_price_non_negative CHECK (price >= 0),
      image_url VARCHAR(255) NULL,
      options JSONB NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE UNIQUE INDEX uq_menus_active_name ON menus (LOWER(name)) WHERE is_active = true;
    CREATE INDEX idx_menus_updated_by ON menus (updated_by) WHERE updated_by IS NOT NULL;

    -- =========================================================================
    -- 9. MENU_RECIPES (Opsional — Fase I)
    -- =========================================================================
    CREATE TABLE menu_recipes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      menu_id UUID NOT NULL REFERENCES menus(id) ON DELETE RESTRICT,
      ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      qty_per_portion NUMERIC(10,3) NOT NULL
        CONSTRAINT chk_menu_recipes_qty_positive CHECK (qty_per_portion > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_menu_recipes_pair UNIQUE (menu_id, ingredient_id)
    );

    CREATE INDEX idx_menu_recipes_ingredient_id ON menu_recipes (ingredient_id);

    -- =========================================================================
    -- 10. CASHIER_TRANSACTIONS (Opsional — Fase I; v1.3 +customer/table/received)
    -- =========================================================================
    CREATE TABLE cashier_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      service_type VARCHAR(20) NOT NULL DEFAULT 'dine_in'
        CONSTRAINT chk_cashier_tx_service_type CHECK (service_type IN ('dine_in', 'takeaway')),
      customer_name VARCHAR(100) NULL,
      table_label VARCHAR(40) NULL,
      table_released_at TIMESTAMPTZ NULL,
      received_at TIMESTAMPTZ NULL,
      received_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
      total_amount NUMERIC(12,2) NOT NULL
        CONSTRAINT chk_cashier_tx_total_positive CHECK (total_amount > 0),
      notes TEXT NULL,
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX idx_cashier_tx_created ON cashier_transactions (created_at DESC);
    CREATE INDEX idx_cashier_tx_user_created ON cashier_transactions (created_by, created_at DESC);
    CREATE INDEX idx_cashier_tx_received_by
      ON cashier_transactions (received_by)
      WHERE received_by IS NOT NULL;
    CREATE INDEX idx_cashier_tx_active_tables
      ON cashier_transactions (table_label)
      WHERE service_type = 'dine_in' AND table_label IS NOT NULL AND table_released_at IS NULL;

    -- =========================================================================
    -- 11. CASHIER_TRANSACTION_ITEMS (Opsional — Fase I)
    -- =========================================================================
    CREATE TABLE cashier_transaction_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      transaction_id UUID NOT NULL REFERENCES cashier_transactions(id) ON DELETE CASCADE,
      menu_id UUID NOT NULL REFERENCES menus(id) ON DELETE RESTRICT,
      portions INTEGER NOT NULL
        CONSTRAINT chk_cashier_items_portions_positive CHECK (portions > 0),
      unit_price NUMERIC(12,2) NOT NULL
        CONSTRAINT chk_cashier_items_unit_price_non_negative CHECK (unit_price >= 0),
      subtotal NUMERIC(12,2) NOT NULL
        CONSTRAINT chk_cashier_items_subtotal_exact CHECK (subtotal = portions * unit_price),
      selected_options JSONB NULL
    );

    CREATE INDEX idx_cashier_items_tx ON cashier_transaction_items (transaction_id);
    CREATE INDEX idx_cashier_items_menu ON cashier_transaction_items (menu_id);

    -- =========================================================================
    -- 12. FINANCIAL_RECORDS (Opsional — Fase I; v1.3 +payment_method/counterparty)
    -- =========================================================================
    CREATE TABLE financial_records (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      type VARCHAR(20) NOT NULL
        CONSTRAINT chk_financial_records_type CHECK (type IN ('income', 'expense')),
      category VARCHAR(50) NOT NULL,
      amount NUMERIC(12,2) NOT NULL
        CONSTRAINT chk_financial_records_amount_positive CHECK (amount > 0),
      description TEXT NOT NULL,
      payment_method VARCHAR(30) NULL,
      counterparty VARCHAR(120) NULL,
      source VARCHAR(20) NOT NULL DEFAULT 'manual'
        CONSTRAINT chk_financial_records_source CHECK (source IN ('manual', 'cashier', 'ocr')),
      reference_type VARCHAR(50) NULL,
      reference_id UUID NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX idx_financial_records_recorded ON financial_records (recorded_at DESC);
    CREATE INDEX idx_financial_records_type_recorded ON financial_records (type, recorded_at DESC);
    CREATE INDEX idx_financial_records_created_by ON financial_records (created_by);
    CREATE INDEX idx_financial_records_ref
      ON financial_records (reference_type, reference_id)
      WHERE reference_id IS NOT NULL;

    -- =========================================================================
    -- 13. RECEIPT_UPLOADS (Opsional — Fase I, Foto-Only)
    -- =========================================================================
    CREATE TABLE receipt_uploads (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id UUID NULL UNIQUE REFERENCES ai_recommendations_history(id) ON DELETE SET NULL,
      receipt_hash VARCHAR(64) NOT NULL,
      storage_path VARCHAR(255) NOT NULL,
      mime_type VARCHAR(30) NOT NULL
        CONSTRAINT chk_receipt_uploads_mime_photo_only CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
      file_size_bytes INTEGER NOT NULL
        CONSTRAINT chk_receipt_uploads_max_5mb CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
      status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CONSTRAINT chk_receipt_uploads_status CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
      uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX uq_receipt_uploads_hash_non_failed
      ON receipt_uploads (receipt_hash)
      WHERE status <> 'failed';
    CREATE INDEX idx_receipt_uploads_user_created ON receipt_uploads (uploaded_by, created_at DESC);

    -- =========================================================================
    -- HARDENING: Aktifkan RLS deny-by-default untuk role publik anon/authenticated
    -- (Express via pg.Pool & migrasi tetap berjalan normal sebagai pemilik tabel)
    -- =========================================================================
    ALTER TABLE users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE authentications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;
    ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
    ALTER TABLE stock_mutations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ai_recommendations_history ENABLE ROW LEVEL SECURITY;
    ALTER TABLE menus ENABLE ROW LEVEL SECURITY;
    ALTER TABLE menu_recipes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE cashier_transactions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE cashier_transaction_items ENABLE ROW LEVEL SECURITY;
    ALTER TABLE financial_records ENABLE ROW LEVEL SECURITY;
    ALTER TABLE receipt_uploads ENABLE ROW LEVEL SECURITY;
    ALTER TABLE IF EXISTS pgmigrations ENABLE ROW LEVEL SECURITY;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS receipt_uploads;
    DROP TABLE IF EXISTS financial_records;
    DROP TABLE IF EXISTS cashier_transaction_items;
    DROP TABLE IF EXISTS cashier_transactions;
    DROP TABLE IF EXISTS menu_recipes;
    DROP TABLE IF EXISTS menus;
    DROP TABLE IF EXISTS ai_recommendations_history;
    DROP TABLE IF EXISTS stock_mutations;
    DROP TABLE IF EXISTS stock_batches;
    DROP TABLE IF EXISTS ingredients;
    DROP TABLE IF EXISTS idempotency_keys;
    DROP TABLE IF EXISTS authentications;
    DROP TABLE IF EXISTS users;
  `);
};