exports.shorthands = undefined;

const CHAT_TABLES = [
  'ai_chat_sessions',
  'ai_chat_messages',
  'pgvector',
];

exports.up = (pgm) => {
  const appBackendGrantsAndPolicies = CHAT_TABLES.map(
    (table) => `
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO app_backend;
      DROP POLICY IF EXISTS p_app_backend_all ON public.${table};
      CREATE POLICY p_app_backend_all
        ON public.${table}
        FOR ALL
        TO app_backend
        USING (true)
        WITH CHECK (true);`,
  ).join('\n');

  const revokeAnonAuthSql = CHAT_TABLES.map(
    (table) => `
      REVOKE ALL ON public.${table} FROM PUBLIC;
      REVOKE ALL ON public.${table} FROM lapak_ai_readonly;`,
  ).join('\n');

  pgm.sql(`
    -- =========================================================================
    -- 1. Aktifkan pgvector (schema extensions) & tabel persistent chat + guidebook RAG
    -- =========================================================================
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

    GRANT USAGE ON SCHEMA extensions TO lapak_ai_readonly;
    ALTER ROLE lapak_ai_readonly SET search_path = public, extensions;

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT USAGE ON SCHEMA extensions TO app_backend;
        ALTER ROLE app_backend SET search_path = public, extensions;
      END IF;
    END
    $$;

    CREATE TABLE IF NOT EXISTS public.ai_chat_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      title VARCHAR(120) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_user_updated
      ON public.ai_chat_sessions (user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS public.ai_chat_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL REFERENCES public.ai_chat_sessions(id) ON DELETE CASCADE,
      role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      citations JSONB NOT NULL DEFAULT '[]'::jsonb,
      sources_used TEXT[] NOT NULL DEFAULT '{}'::text[],
      guardrail_triggered BOOLEAN NOT NULL DEFAULT FALSE,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_session_created
      ON public.ai_chat_messages (session_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS public.pgvector (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_key VARCHAR(120) UNIQUE NOT NULL,
      feature_area VARCHAR(50) NOT NULL,
      title VARCHAR(160) NOT NULL,
      content TEXT NOT NULL,
      content_hash CHAR(64) NOT NULL,
      embedding extensions.vector(768) NOT NULL,
      fts TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('indonesian', COALESCE(title, '') || ' ' || COALESCE(content, ''))
      ) STORED,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_pgvector_embedding_hnsw
      ON public.pgvector
      USING hnsw (embedding extensions.vector_cosine_ops);

    CREATE INDEX IF NOT EXISTS idx_pgvector_fts_gin
      ON public.pgvector
      USING gin (fts);

    -- =========================================================================
    -- 2. RLS & Least-Privilege Grants (Express RW, AI Service zero direct access)
    -- =========================================================================
    ALTER TABLE public.ai_chat_sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.pgvector ENABLE ROW LEVEL SECURITY;

    ${revokeAnonAuthSql}

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public.ai_chat_sessions, public.ai_chat_messages, public.pgvector FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public.ai_chat_sessions, public.ai_chat_messages, public.pgvector FROM authenticated;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        ${appBackendGrantsAndPolicies}
      END IF;
    END
    $$;

    -- =========================================================================
    -- 3. Fungsi Read-Only Stok & FIFO Saat Ini (PRD-04) + Guidebook RAG Search (PRD-03)
    -- =========================================================================
    CREATE OR REPLACE FUNCTION public.fn_ai_stock_status()
    RETURNS TABLE (
      ingredient_id UUID,
      ingredient_name VARCHAR(100),
      category VARCHAR(50),
      base_unit VARCHAR(20),
      usable_stock NUMERIC,
      min_stock_alert NUMERIC,
      default_unit_cost NUMERIC,
      expiring_soon_qty NUMERIC,
      expired_unwasted_qty NUMERIC,
      nearest_expiry_date DATE,
      stock_status VARCHAR(20)
    )
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
      WITH wita_clock AS (
        SELECT
          NOW() AS now_ts,
          (NOW() AT TIME ZONE 'Asia/Makassar')::date AS wita_today
      ),
      agg AS (
        SELECT
          i.id AS ingredient_id,
          i.name AS ingredient_name,
          i.category,
          i.base_unit,
          ROUND(
            COALESCE(
              SUM(CASE WHEN b.expired_at > c.now_ts THEN b.remaining_qty ELSE 0 END),
              0
            ),
            3
          ) AS usable_stock,
          i.min_stock_threshold AS min_stock_alert,
          i.default_unit_cost,
          ROUND(
            COALESCE(
              SUM(
                CASE
                  WHEN b.expired_at > c.now_ts
                    AND (b.expired_at AT TIME ZONE 'Asia/Makassar')::date <= (c.wita_today + 3)
                  THEN b.remaining_qty
                  ELSE 0
                END
              ),
              0
            ),
            3
          ) AS expiring_soon_qty,
          ROUND(
            COALESCE(
              SUM(CASE WHEN b.expired_at <= c.now_ts THEN b.remaining_qty ELSE 0 END),
              0
            ),
            3
          ) AS expired_unwasted_qty,
          MIN((b.expired_at AT TIME ZONE 'Asia/Makassar')::date)
            FILTER (WHERE b.expired_at > c.now_ts AND b.remaining_qty > 0) AS nearest_expiry_date
        FROM public.ingredients i
        CROSS JOIN wita_clock c
        LEFT JOIN public.stock_batches b
          ON b.ingredient_id = i.id AND b.remaining_qty > 0
        WHERE i.is_active = true
        GROUP BY
          i.id,
          i.name,
          i.category,
          i.base_unit,
          i.min_stock_threshold,
          i.default_unit_cost
      )
      SELECT
        a.ingredient_id,
        a.ingredient_name,
        a.category,
        a.base_unit,
        a.usable_stock,
        a.min_stock_alert,
        a.default_unit_cost,
        a.expiring_soon_qty,
        a.expired_unwasted_qty,
        a.nearest_expiry_date,
        CASE
          WHEN a.usable_stock <= 0 THEN 'OUT_OF_STOCK'
          WHEN a.usable_stock <= a.min_stock_alert THEN 'LOW'
          ELSE 'SAFE'
        END::varchar(20) AS stock_status
      FROM agg a
      ORDER BY
        CASE
          WHEN a.usable_stock <= 0 THEN 0
          WHEN a.usable_stock <= a.min_stock_alert THEN 1
          ELSE 2
        END ASC,
        a.expiring_soon_qty DESC,
        a.ingredient_name ASC;
    $$;

    CREATE OR REPLACE FUNCTION public.fn_ai_search_guidebook(
      p_embedding extensions.vector(768),
      p_query TEXT,
      p_limit INTEGER DEFAULT 4
    )
    RETURNS TABLE (
      source_key VARCHAR(120),
      feature_area VARCHAR(50),
      title VARCHAR(160),
      content TEXT,
      vector_score DOUBLE PRECISION,
      fts_score DOUBLE PRECISION,
      hybrid_score DOUBLE PRECISION
    )
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, extensions, pg_temp
    AS $$
      WITH query_terms AS (
        SELECT NULLIF(
          replace(plainto_tsquery('indonesian', COALESCE(p_query, ''))::text, ' & ', ' | '),
          ''
        )::tsquery AS tsq
      ),
      scored AS (
        SELECT
          c.source_key,
          c.feature_area,
          c.title,
          c.content,
          (1 - (c.embedding <=> p_embedding))::double precision AS vector_score,
          COALESCE(ts_rank_cd(c.fts, qt.tsq), 0)::double precision AS fts_score
        FROM public.pgvector c
        CROSS JOIN query_terms qt
      )
      SELECT
        s.source_key,
        s.feature_area,
        s.title,
        s.content,
        s.vector_score,
        s.fts_score,
        (0.7 * s.vector_score + 0.3 * LEAST(s.fts_score, 1.0)) AS hybrid_score
      FROM scored s
      WHERE (0.7 * s.vector_score + 0.3 * LEAST(s.fts_score, 1.0)) >= 0.62
      ORDER BY hybrid_score DESC
      LIMIT LEAST(GREATEST(COALESCE(p_limit, 4), 1), 6);
    $$;

    REVOKE ALL ON FUNCTION public.fn_ai_stock_status() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.fn_ai_search_guidebook(extensions.vector(768), TEXT, INTEGER) FROM PUBLIC;

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.fn_ai_stock_status() FROM anon;
        REVOKE ALL ON FUNCTION public.fn_ai_search_guidebook(extensions.vector(768), TEXT, INTEGER) FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.fn_ai_stock_status() FROM authenticated;
        REVOKE ALL ON FUNCTION public.fn_ai_search_guidebook(extensions.vector(768), TEXT, INTEGER) FROM authenticated;
      END IF;
    END
    $$;

    GRANT EXECUTE ON FUNCTION public.fn_ai_stock_status() TO lapak_ai_readonly;
    GRANT EXECUTE ON FUNCTION public.fn_ai_search_guidebook(extensions.vector(768), TEXT, INTEGER) TO lapak_ai_readonly;
  `);
};

exports.down = (pgm) => {
  const dropPoliciesSql = CHAT_TABLES.map(
    (table) => `DROP POLICY IF EXISTS p_app_backend_all ON public.${table};`,
  ).join('\n');

  pgm.sql(`
    DROP FUNCTION IF EXISTS public.fn_ai_search_guidebook(extensions.vector(768), TEXT, INTEGER);
    DROP FUNCTION IF EXISTS public.fn_ai_stock_status();

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        ${dropPoliciesSql}
      END IF;
    END
    $$;

    DROP TABLE IF EXISTS public.pgvector;
    DROP TABLE IF EXISTS public.ai_chat_messages;
    DROP TABLE IF EXISTS public.ai_chat_sessions;
  `);
};
