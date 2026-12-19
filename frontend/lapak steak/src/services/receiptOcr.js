import { createRecord, request } from './apiData'

import { invalidateXaiCache } from './xaiCache'

const ocrPath = '/api/v1/ai/ocr'

export function uploadReceipt(photo, key, signal) {
  const data = new FormData()
  data.append('receipt_image', photo)
  return request(ocrPath, { method: 'post', data, headers: { 'Idempotency-Key': key }, timeout: 30000, signal })
}

export async function waitForReceipt(jobId, signal) {
  const url = '/api/v1/jobs/' + encodeURIComponent(jobId)
  const deadline = Date.now() + 60000
  do {
    const job = await request(url, { signal })
    if (job.state === 'succeeded' || job.state === 'failed') return job
    await new Promise(resolve => setTimeout(resolve, 2000))
  } while (Date.now() < deadline && !signal.aborted)
  throw new Error('Struk masih diproses. Pilih Cek hasil lagi untuk melanjutkan.')
}

export async function confirmReceipt(receiptId, date, rows, requestKey) {
  const saved = await createRecord(ocrPath + '/' + encodeURIComponent(receiptId) + '/confirm', {
    recorded_at: date + 'T00:00:00+08:00',
    items: rows.map(row => ({ ingredient_id: row.itemId, qty: Number(row.quantity), unit_cost: Number(row.unitCost) })),
  }, requestKey)
  invalidateXaiCache('finance', 'shopping')
  return saved
}
