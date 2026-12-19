const path = require('node:path');
const dotenv = require('dotenv');
const { getPool, closeDatabase } = require('../config/database');
const logger = require('../config/logger');
const { GUIDEBOOK_CHUNKS, computeContentHash } = require('../database/seeds/guidebookData');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEFAULT_EMBEDDING_MODEL = process.env.EMBEDDING_MODEL_ID || 'gemini-embedding-001';
const MAX_ERROR_MESSAGE_LENGTH = 200;

function redactSecrets(text, apiKey = '') {
  let out = String(text ?? '');
  const cleanKey = String(apiKey || '').trim();
  if (cleanKey) {
    out = out.split(cleanKey).join('[REDACTED]');
    const encodedKey = encodeURIComponent(cleanKey);
    if (encodedKey && encodedKey !== cleanKey) {
      out = out.split(encodedKey).join('[REDACTED]');
    }
  }
  out = out.replace(/([?&]key=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  out = out.replace(/(x-goog-api-key\s*[:=]\s*["']?)[^\s"',;}<>]+/gi, '$1[REDACTED]');
  out = out.replace(/(bearer\s+)[^\s"',;}<>]+/gi, '$1[REDACTED]');
  out = out.replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, '[REDACTED]');
  out = out.replace(/\bgsk_[0-9A-Za-z_-]{10,}\b/g, '[REDACTED]');
  return out;
}

function sanitizeErrorMessage(rawText, apiKey = '', maxLength = MAX_ERROR_MESSAGE_LENGTH) {
  // Redaksi wajib dijalankan SEBELUM pemotongan panjang agar potongan secret tidak bocor
  const redacted = redactSecrets(rawText, apiKey).replace(/\s+/g, ' ').trim();
  if (redacted.length <= maxLength) {
    return redacted;
  }
  return `${redacted.slice(0, maxLength)}...`;
}

function formatUpstreamHttpError(status, rawBody, apiKey = '') {
  let safeSummary = '';
  try {
    const parsed = JSON.parse(String(rawBody || ''));
    const apiStatus = parsed?.error?.status ? `${parsed.error.status}: ` : '';
    const apiMessage = parsed?.error?.message || parsed?.message || '';
    if (apiStatus || apiMessage) {
      safeSummary = sanitizeErrorMessage(`${apiStatus}${apiMessage}`, apiKey, MAX_ERROR_MESSAGE_LENGTH);
    }
  } catch {
    // Jangan mencetak respons non-JSON mentah dari upstream/proxy
    safeSummary = '';
  }

  return safeSummary
    ? `Gemini embedContent gagal (HTTP ${status}): ${safeSummary}`
    : `Gemini embedContent gagal (HTTP ${status})`;
}

function formatCliError(err, apiKey = process.env.GEMINI_API_KEY || '') {
  const rawMessage = err && err.message ? err.message : String(err);
  return {
    name: err?.name || 'Error',
    code: err?.code || undefined,
    message: sanitizeErrorMessage(rawMessage, apiKey, 300),
  };
}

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
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi untuk proses embedding guidebook');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:embedContent`;
  let response;
  let transportErrorMessage = '';
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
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
  } catch (err) {
    // Sengaja tidak meneruskan raw err sebagai cause agar URL/header/secret tidak ikut terbawa
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      transportErrorMessage = 'Koneksi Gemini embedContent timeout (melebihi 10 detik)';
    } else {
      const causeMsg = err?.cause?.message ? ` (${err.cause.message})` : '';
      const safeDetail = sanitizeErrorMessage(`${err?.message || String(err)}${causeMsg}`, cleanKey);
      transportErrorMessage = `Koneksi Gemini embedContent gagal: ${safeDetail}`;
    }
  }

  if (transportErrorMessage) {
    throw new Error(transportErrorMessage);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(formatUpstreamHttpError(response.status, errText, cleanKey));
  }

  let json;
  try {
    json = await response.json();
  } catch {
    throw new Error('Respons Gemini embedContent bukan JSON yang valid');
  }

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

  const cleanApiKey = String(apiKey || '').trim();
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
        apiKey: cleanApiKey,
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
       VALUES ($1, $2, $3, $4, $5, $6::extensions.vector, NOW())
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
      logger.error(
        { error: formatCliError(err, process.env.GEMINI_API_KEY || '') },
        'Guidebook RAG ingestion failed',
      );
      await closeDatabase().catch(() => {});
      process.exit(1);
    });
}

module.exports = {
  redactSecrets,
  sanitizeErrorMessage,
  formatUpstreamHttpError,
  formatCliError,
  formatVectorLiteral,
  embedDocumentViaGemini,
  ingestGuidebook,
};
