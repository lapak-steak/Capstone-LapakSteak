import { createRecord, findRecord, list, request } from './apiData'
import { recordedDate } from './inventoryService'
import { getXaiCache, getXaiCacheRevision, invalidateXaiCache, writeXaiCache } from './xaiCache'

const financePath = '/api/v1/finances'
export const incomeCategories = ['Penjualan', 'Setoran modal', 'Pendapatan lain']
export const expenseCategories = ['Bahan baku', 'Operasional', 'Utilitas', 'Lainnya']
export const receiptMethods = ['Tunai', 'Transfer bank', 'QRIS', 'Lainnya']
const sourceNames = { cashier: 'Kasir', ocr: 'Scan struk', manual: 'Manual' }

function mapRecord(row) {
  return {
    id: row.id, type: row.type, name: row.description, category: row.category, amount: Number(row.amount),
    method: row.payment_method, counterparty: row.counterparty, origin: sourceNames[row.source] ?? row.source,
    date: recordedDate(row.recorded_at), recordedBy: row.created_by_name,
  }
}

export async function getFinances(start, end, signal) {
  const params = { start_date: start || undefined, end_date: end || undefined }
  const [records, summary] = await Promise.all([
    list(financePath, params, signal),
    request(financePath + '/summary', { params, signal }),
  ])
  return {
    records: records.map(mapRecord),
    income: Number(summary.total_income), expense: Number(summary.total_expense), balance: Number(summary.net_balance),
  }
}

export async function getFinance(id, type, date, signal) {
  const row = await findRecord(financePath, id, { type, start_date: date, end_date: date }, signal)
  return row?.type === type ? mapRecord(row) : null
}

export async function saveFinance(values, type, requestKey) {
  const saved = await createRecord(financePath, {
    type, category: values.category, amount: Number(values.amount), description: values.name.trim(),
    payment_method: values.method || null, counterparty: values.counterparty?.trim() || null,
    recorded_at: values.date + 'T00:00:00+08:00',
  }, requestKey)
  // The daily report also compares transactions from prior dates.
  invalidateXaiCache('finance')
  return saved
}

export function getCachedFinanceXai(targetDate) {
  return targetDate ? getXaiCache('finance', targetDate) : null
}

export async function getFinanceXaiRecap(targetDate, signal, forceRefresh = false) {
  if (!forceRefresh && targetDate) {
    const cached = getCachedFinanceXai(targetDate)
    if (cached) return { ...cached, cached: true }
  }
  const revision = getXaiCacheRevision('finance')
  const data = await request('/api/v1/ai/xai/finance', {
    method: 'post',
    data: { target_date: targetDate || undefined, force_refresh: Boolean(forceRefresh) },
    signal,
    timeout: 40000,
  })
  const resolvedDate = data?.target_date || targetDate
  if (resolvedDate && !signal?.aborted && revision === getXaiCacheRevision('finance')) {
    writeXaiCache('finance', resolvedDate, data)
    if (targetDate && targetDate !== resolvedDate) writeXaiCache('finance', targetDate, data)
  }
  return data
}
