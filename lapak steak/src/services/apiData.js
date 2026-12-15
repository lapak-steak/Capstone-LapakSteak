import { authenticatedRequest } from './authService'

export async function request(url, config = {}) {
  const { data } = await authenticatedRequest({ url, ...config })
  return data.data
}

export function createRecord(url, data, requestKey) {
  return request(url, { method: 'post', data, headers: { 'Idempotency-Key': requestKey(data) } })
}

export async function listPage(url, params, signal) {
  const { data } = await authenticatedRequest({ url, params, signal })
  if (!Array.isArray(data.data) || !Number.isInteger(data.meta?.total_pages)) {
    throw new Error('Respons daftar dari server tidak valid.')
  }
  return { rows: data.data, totalPages: data.meta.total_pages, total: data.meta.total }
}

export async function list(url, params, signal, matchId) {
  const entries = new Map()
  let pages
  let page = 1
  do {
    const { rows, totalPages } = await listPage(url, { ...params, page, limit: 100 }, signal)
    pages = totalPages
    for (const row of rows) {
      if (row.id === matchId) return row
      if (!matchId) entries.set(row.id, row)
    }
    page += 1
  } while (page <= pages)
  return matchId ? null : [...entries.values()]
}

export async function findRecord(url, id, params, signal) {
  try {
    return await request(url + '/' + encodeURIComponent(id), { signal })
  } catch (error) {
    if (error.response?.status !== 404) throw error
    // Versi backend sebelum endpoint detail memakai daftar berpaginasi.
    if (error.response.data?.message?.startsWith('Route GET ')) return list(url, params, signal, id)
    return null
  }
}
