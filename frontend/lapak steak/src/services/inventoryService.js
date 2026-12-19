import { createRecord, findRecord, list, listPage, request } from './apiData'
import { invalidateXaiCache } from './xaiCache'
import { formatBatchExpiry, getBatchUsableDateWita, inclusiveDateToExpiryIso } from '../utils/expiryDisplay'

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

export function expiryTime(value) {
  return formatBatchExpiry(value, recordedTime)
}

export function recordedDate(value) {
  const { year, month, day } = Object.fromEntries(witaDay.formatToParts(new Date(value)).map(part => [part.type, part.value]))
  return [year, month, day].join('-')
}

export function dateOffset(days = 0) {
  return recordedDate(Date.now() + days * 86400000)
}

export function apiError(error) {
  return error.response?.data?.message || error.message || 'Data gagal diproses.'
}

function ingredient(row) {
  return {
    id: row.id, name: row.name, category: row.category ?? '', unit: row.base_unit,
    stock: Number(row.usable_stock ?? row.current_stock), minimum: Number(row.min_stock_threshold),
    lowStock: row.is_low_stock,
    expiredStock: row.expired_stock == null ? null : Number(row.expired_stock),
    baseUnitLocked: row.base_unit_locked,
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
  const row = await request(ingredientsPath + '/' + encodeURIComponent(id), { signal })
  return { ...ingredient(row), activeBatches: (row.active_batches ?? []).map(stockBatch).sort(oldestFirst) }
}

export async function saveIngredient(values, id, requestKey) {
  const data = {
    name: values.name.trim(), category: values.category.trim() || null, base_unit: values.unit.trim().toLowerCase(),
    min_stock_threshold: Number(values.minimum), shelf_life_days: Number(values.shelf_life_days),
    default_unit_cost: values.price === '' ? null : Number(values.price),
    storage_location: values.location.trim() || null, default_supplier: values.supplier.trim() || null,
  }
  const saved = await (id
    ? request(ingredientsPath + '/' + encodeURIComponent(id), { method: 'put', data })
    : createRecord(ingredientsPath, data, requestKey))
  invalidateXaiCache('shopping')
  return saved
}

export async function disableIngredient(id) {
  const saved = await request(ingredientsPath + '/' + encodeURIComponent(id), { method: 'delete' })
  invalidateXaiCache('shopping')
  return saved
}

export function oldestFirst(a, b) {
  return a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id)
}

const batchStatuses = {
  SAFE: { label: 'Aman', tone: 'green' },
  WARNING: { label: 'Mendekati batas simpan', tone: 'orange' },
  EXPIRED: { label: 'Kedaluwarsa', tone: 'danger' },
}

function stockBatch(row) {
  return {
    id: row.id, itemId: row.ingredient_id, name: row.ingredient_name, unit: row.base_unit,
    initial: Number(row.initial_qty), remaining: Number(row.remaining_qty),
    price: row.unit_cost == null ? null : Number(row.unit_cost),
    receivedAt: row.received_at, receivedOn: witaDay.format(new Date(row.received_at)),
    expiryAt: row.expired_at, useBy: getBatchUsableDateWita(row.expired_at),
    status: batchStatuses[row.expiry_status],
  }
}

export async function listBatches(signal) {
  return (await list(batchesPath, {}, signal)).map(stockBatch)
}

export async function countExpiredBatches(signal) {
  const { total } = await listPage(batchesPath, { expiry_status: 'EXPIRED', limit: 1 }, signal)
  return total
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
  const row = await findRecord(mutationsPath, id, { start_date: date, end_date: date }, signal)
  return row ? movement(row) : null
}

export async function saveMovement(values, requestKey) {
  const data = {
    ingredient_id: values.itemId, type: types[values.type], qty: Number(values.quantity), notes: values.note?.trim() || null,
  }
  if (values.inputUnit?.trim()) data.input_unit = values.inputUnit.trim().toLowerCase()
  if (values.type === 'masuk') {
    if (values.date) data.received_at = values.date + 'T00:00:00+08:00'
    if (values.useBy) data.expired_at = inclusiveDateToExpiryIso(values.useBy)
    if (values.unitCost != null && values.unitCost !== '') data.unit_cost = Number(values.unitCost)
  }
  if (values.type === 'buang' && values.batchId) data.batch_id = values.batchId
  const saved = await createRecord(mutationsPath, data, requestKey)
  invalidateXaiCache('finance', 'shopping')
  return saved
}

export function getDashboardSummary(signal, params) {
  return request('/api/v1/dashboard/summary', { signal, params })
}

export async function getDashboard(signal) {
  const [summary, batches] = await Promise.all([
    getDashboardSummary(signal),
    listBatches(signal),
  ])
  return { summary, batches }
}

export async function getStockTrends(start, end, signal) {
  const params = { start_date: start, end_date: end }
  const analytics = await request('/api/v1/dashboard/analytics', { params, signal })
  return analytics.daily_trends
}
