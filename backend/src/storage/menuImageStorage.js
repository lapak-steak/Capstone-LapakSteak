const env = require('../config/env');
const logger = require('../config/logger');

const DEFAULT_STORAGE_TIMEOUT_MS = 15000;
const MAX_PUBLIC_URL_LENGTH = 255;

function createStorageError(message, { statusCode = 502, code = 'STORAGE_UPLOAD_FAILED' } = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  err.isStorageError = true;
  return err;
}

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function encodeObjectPath(objectPath) {
  return String(objectPath || '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function createMenuImageStorage({
  supabaseUrl = env.supabaseUrl,
  serviceRoleKey = env.supabaseServiceRoleKey,
  bucket = env.supabaseMenuImagesBucket,
  timeoutMs = DEFAULT_STORAGE_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  async function uploadMenuImage({ buffer, mimeType, objectPath, requestId } = {}) {
    const cleanBaseUrl = normalizeBaseUrl(supabaseUrl);
    const cleanKey = String(serviceRoleKey || '').trim();
    const cleanBucket = String(bucket || '').trim();
    const encodedPath = encodeObjectPath(objectPath);

    if (
      !cleanBaseUrl ||
      cleanBaseUrl.includes('your-project') ||
      !cleanKey ||
      cleanKey.startsWith('change_me') ||
      !cleanBucket
    ) {
      throw createStorageError('Penyimpanan foto menu belum dikonfigurasi pada server', {
        statusCode: 503,
        code: 'STORAGE_NOT_CONFIGURED',
      });
    }

    if (!Buffer.isBuffer(buffer) || buffer.length === 0 || !mimeType || !encodedPath) {
      throw createStorageError('Data berkas foto menu tidak valid untuk diunggah', {
        statusCode: 500,
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }

    const encodedBucket = encodeURIComponent(cleanBucket);
    const uploadUrl = `${cleanBaseUrl}/storage/v1/object/${encodedBucket}/${encodedPath}`;
    const publicUrl = `${cleanBaseUrl}/storage/v1/object/public/${encodedBucket}/${encodedPath}`;

    if (publicUrl.length > MAX_PUBLIC_URL_LENGTH) {
      throw createStorageError('URL foto menu melebihi batas panjang yang diizinkan', {
        statusCode: 500,
        code: 'STORAGE_URL_TOO_LONG',
      });
    }

    try {
      const response = await fetchImpl(uploadUrl, {
        method: 'POST',
        headers: {
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
          'Content-Type': mimeType,
          'x-upsert': 'false',
          'cache-control': 'max-age=31536000',
        },
        body: buffer,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        logger.warn(
          {
            requestId,
            status: response.status,
            bucket: cleanBucket,
            objectPath: encodedPath,
          },
          'Supabase Storage menu image upload returned non-2xx status',
        );
        throw createStorageError('Gagal menyimpan foto menu ke penyimpanan cloud', {
          statusCode: 502,
          code: 'STORAGE_UPLOAD_FAILED',
        });
      }

      return {
        imageUrl: publicUrl,
        bucket: cleanBucket,
        objectPath: encodedPath,
      };
    } catch (err) {
      if (err && err.isStorageError) {
        throw err;
      }

      const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
      logger.warn(
        {
          requestId,
          bucket: cleanBucket,
          objectPath: encodedPath,
          reason: isTimeout ? 'timeout' : err?.message || 'network_error',
        },
        'Supabase Storage menu image upload failed',
      );

      if (isTimeout) {
        throw createStorageError('Permintaan unggah foto menu melewati batas waktu', {
          statusCode: 504,
          code: 'STORAGE_TIMEOUT',
        });
      }

      throw createStorageError('Layanan penyimpanan foto menu sedang tidak dapat dijangkau', {
        statusCode: 502,
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }
  }

  return {
    uploadMenuImage,
  };
}

const defaultMenuImageStorage = createMenuImageStorage();

module.exports = {
  DEFAULT_STORAGE_TIMEOUT_MS,
  MAX_PUBLIC_URL_LENGTH,
  createMenuImageStorage,
  uploadMenuImage: defaultMenuImageStorage.uploadMenuImage,
};
