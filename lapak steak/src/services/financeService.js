import { dateOffset } from '../data/mockInventory'
import { saveRecord } from './demoService'

export const incomeCategories = ['Penjualan', 'Setoran modal', 'Pendapatan lain']
export const receiptMethods = ['Tunai', 'Transfer bank', 'QRIS', 'Lainnya']
const allowedFiles = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

export async function readReceipt(file) {
  if (!file?.size) return undefined
  if (!allowedFiles.includes(file.type)) throw new Error('Bukti harus berupa JPG, PNG, WebP, atau PDF.')
  if (file.size > 1024 * 1024) throw new Error('Ukuran bukti maksimal 1 MB untuk penyimpanan demo.')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Bukti penerimaan tidak dapat dibaca.'))
    reader.onload = () => resolve({ name: file.name, dataUrl: reader.result })
    reader.readAsDataURL(file)
  })
}

export function saveIncome(values, id) {
  const name = values.name.trim()
  const source = values.source.trim()
  const amount = Number(values.amount)
  const date = new Date(values.date + 'T00:00:00Z')
  if (!name || !source) throw new Error('Keterangan dan sumber pemasukan wajib diisi.')
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error('Nominal harus berupa rupiah bulat yang lebih dari nol.')
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== values.date || values.date > dateOffset()) {
    throw new Error('Tanggal pemasukan tidak valid.')
  }
  if (!incomeCategories.includes(values.category) || !receiptMethods.includes(values.method)) throw new Error('Pilih kategori dan metode penerimaan.')
  return saveRecord('incomes', { ...values, name, source, amount }, id)
}
