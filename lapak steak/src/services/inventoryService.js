import { authenticatedRequest } from './authService'

const ingredientsPath = '/api/v1/ingredients'
const batchesPath = '/api/v1/stocks/batches'
const mutationsPath = '/api/v1/stocks/mutations'
const types = { masuk: 'in', pakai: 'used', buang: 'wasted' }
const localTypes = { in: 'masuk', used: 'pakai', wasted: 'buang' }
const witaDay = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Makassar',
})
const witaTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar',
})

export function recordedTime(value) {
  return value ? witaTime.format(new Date(value)) + ' WITA' : '—'
}

export function apiError(error) {
  return error.response?.data?.message || error.message || 'Data gagal diproses.'
}

async function request(url, config = {}) {
  const { data } = await authenticatedRequest({ url, ...config })
  return data.data
}

async function list(url, params, signal, matchId) {
  const rows = new Map()
  let pages
  let page = 1
  do {
    const { data } = await authenticatedRequest({ url, params: { ...params, page, limit: 100 }, signal })
    pages = data.meta?.total_pages
    if (!Array.isArray(data.data) || !Number.isInteger(pages)) throw new Error('Respons daftar dari server tidak valid.')
    for (const row of data.data) {
      if (row.id === matchId) return row
      if (!matchId) rows.set(row.id, row)
    }
    page += 1
  } while (page <= pages)
  return matchId ? null : [...rows.values()]
}

function ingredient(row) {
  return {
    id: row.id, name: row.name, category: row.category ?? '', unit: row.base_unit,
    stock: Number(row.current_stock), minimum: Number(row.min_stock_threshold),
    price: row.default_unit_cost == null ? null : Number(row.default_unit_cost),
    location: row.storage_location ?? '', supplier: row.default_supplier ?? '',
    shelf_life_days: row.shelf_life_days, active: row.is_active,
  }
}

export async function listIngredients(signal) {
  const groups = await Promise.all([true, false].map(is_active => list(ingredientsPath, { is_active }, signal)))
  return [...new Map(groups.flat().map(row => [row.id, ingredient(row)])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
}

export async function getIngredient(id, signal) {
  return ingredient(await request(ingredientsPath + '/' + encodeURIComponent(id), { signal }))
}

export function saveIngredient(values, id, requestKey) {
  const data = {
    name: values.name.trim(), category: values.category.trim() || null, base_unit: values.unit.trim().toLowerCase(),
    min_stock_threshold: Number(values.minimum), shelf_life_days: Number(values.shelf_life_days),
    default_unit_cost: values.price === '' ? null : Number(values.price),
    storage_location: values.location.trim() || null, default_supplier: values.supplier.trim() || null,
  }
  return id
    ? request(ingredientsPath + '/' + encodeURIComponent(id), { method: 'put', data })
    : request(ingredientsPath, { method: 'post', data, headers: { 'Idempotency-Key': requestKey(data) } })
}

export function disableIngredient(id) {
  return request(ingredientsPath + '/' + encodeURIComponent(id), { method: 'delete' })
}

export function oldestFirst(a, b) {
  return a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id)
}

const batchStatuses = {
  SAFE: { label: 'Aman', tone: 'green' },
  WARNING: { label: 'Mendekati batas simpan', tone: 'orange' },
  EXPIRED: { label: 'Kedaluwarsa', tone: 'danger' },
}

export async function listBatches(signal) {
  return (await list(batchesPath, {}, signal)).map(row => ({
    id: row.id, itemId: row.ingredient_id, name: row.ingredient_name, unit: row.base_unit,
    initial: Number(row.initial_qty), remaining: Number(row.remaining_qty),
    price: row.unit_cost == null ? null : Number(row.unit_cost),
    receivedAt: row.received_at, receivedOn: witaDay.format(new Date(row.received_at)),
    expiryAt: row.expired_at, useBy: witaDay.format(new Date(row.expired_at)),
    status: batchStatuses[row.expiry_status],
  }))
}

function movement(row) {
  return {
    id: row.id, itemId: row.ingredient_id, name: row.ingredient_name, batchId: row.batch_id,
    type: localTypes[row.type], quantity: Number(row.qty), note: row.notes, source: row.source,
    date: witaDay.format(new Date(row.created_at)), recordedAt: row.created_at, recordedBy: row.created_by_name,
  }
}

export async function listMovements(start, end, signal) {
  return (await list(mutationsPath, { start_date: start || undefined, end_date: end || undefined }, signal)).map(movement)
}

export async function getMovement(id, date, signal) {
  const row = await list(mutationsPath, { start_date: date, end_date: date }, signal, id)
  return row ? movement(row) : null
}

export function saveMovement(values, requestKey) {
  const data = {
    ingredient_id: values.itemId, type: types[values.type], qty: Number(values.quantity), notes: values.note?.trim() || null,
  }
  if (values.inputUnit?.trim()) data.input_unit = values.inputUnit.trim().toLowerCase()
  if (values.type === 'masuk') {
    if (values.date) data.received_at = values.date + 'T00:00:00+08:00'
    if (values.useBy) data.expired_at = values.useBy + 'T00:00:00+08:00'
    if (values.unitCost != null && values.unitCost !== '') data.unit_cost = Number(values.unitCost)
  }
  if (values.type === 'buang' && values.batchId) data.batch_id = values.batchId
  return request(mutationsPath, { method: 'post', data, headers: { 'Idempotency-Key': requestKey(data) } })
}

export async function getDashboard(start, end, signal) {
  const params = { start_date: start, end_date: end }
  const [summary, analytics, batches] = await Promise.all([
    request('/api/v1/dashboard/summary', { params, signal }),
    request('/api/v1/dashboard/analytics', { params, signal }),
    listBatches(signal),
  ])
  return { summary, trends: analytics.daily_trends, batches }
}
