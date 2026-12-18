const path = require('node:path');
const dotenv = require('dotenv');
const { getPool, closeDatabase } = require('../config/database');
const logger = require('../config/logger');
const { GUIDEBOOK_CHUNKS, computeContentHash } = require('../database/seeds/guidebookData');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEFAULT_EMBEDDING_MODEL = process.env.EMBEDDING_MODEL_ID || 'gemini-embedding-001';

function formatVectorLiteral(values) {
  if (!Array.isArray(values) || values.length !== 768) {
    throw new Error(`Dimensi embedding harus 768, diterima: ${Array.isArray(values) ? values.length : 0}`);
  }
  const clean = values.map((num) => {
    const val = Number(num);
    if (!Number.isFinite(val)) {
      throw new Error('Nilai embedding mengandung non-finite number');
    }
    return val;
  });
  return `[${clean.join(',')}]`;
}

async function embedDocumentViaGemini({
  title,
  content,
  apiKey,
  modelId = DEFAULT_EMBEDDING_MODEL,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi untuk proses embedding guidebook');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:embedContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${modelId}`,
      content: {
        parts: [{ text: `${title}\n\n${content}` }],
      },
      taskType: 'RETRIEVAL_DOCUMENT',
      title,
      outputDimensionality: 768,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini embedContent gagal (${response.status}): ${errText.slice(0, 200)}`);
  }

  const json = await response.json();
  const values = json?.embedding?.values;
  if (!Array.isArray(values) || values.length !== 768) {
    throw new Error('Respons Gemini embedContent tidak memiliki array embedding 768 dimensi');
  }
  return values;
}

async function ingestGuidebook({
  pool = getPool(),
  chunks = GUIDEBOOK_CHUNKS,
  apiKey = process.env.GEMINI_API_KEY || '',
  modelId = DEFAULT_EMBEDDING_MODEL,
  embedFn = null,
} = {}) {
  if (!pool) {
    throw new Error('DATABASE_URL belum dikonfigurasi');
  }

  const { rows: existingRows } = await pool.query(
    'SELECT source_key, content_hash FROM public.pgvector',
  );
  const existingHashes = new Map(
    existingRows.map((row) => [row.source_key, String(row.content_hash || '').trim()]),
  );

  const stats = {
    total: chunks.length,
    insertedOrUpdated: 0,
    skippedUnchanged: 0,
  };

  const resolveEmbedding =
    embedFn ||
    ((chunk) =>
      embedDocumentViaGemini({
        title: chunk.title,
        content: chunk.content,
        apiKey,
        modelId,
      }));

  for (const chunk of chunks) {
    const hash = computeContentHash(chunk.title, chunk.content);
    if (existingHashes.get(chunk.source_key) === hash) {
      stats.skippedUnchanged += 1;
      continue;
    }

    const vector = await resolveEmbedding(chunk);
    const vectorLiteral = formatVectorLiteral(vector);

    await pool.query(
      `INSERT INTO public.pgvector (
         source_key,
         feature_area,
         title,
         content,
         content_hash,
         embedding,
         updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6::vector, NOW())
       ON CONFLICT (source_key) DO UPDATE SET
         feature_area = EXCLUDED.feature_area,
         title = EXCLUDED.title,
         content = EXCLUDED.content,
         content_hash = EXCLUDED.content_hash,
         embedding = EXCLUDED.embedding,
         updated_at = NOW()`,
      [chunk.source_key, chunk.feature_area, chunk.title, chunk.content, hash, vectorLiteral],
    );
    stats.insertedOrUpdated += 1;
  }

  return stats;
}

if (require.main === module) {
  ingestGuidebook()
    .then((stats) => {
      logger.info(stats, 'Guidebook RAG ingestion completed');
      return closeDatabase();
    })
    .catch(async (err) => {
      logger.error({ err }, 'Guidebook RAG ingestion failed');
      await closeDatabase().catch(() => {});
      process.exit(1);
    });
}

module.exports = {
  formatVectorLiteral,
  embedDocumentViaGemini,
  ingestGuidebook,
};
