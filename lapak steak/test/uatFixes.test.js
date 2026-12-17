import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import { mapUserFormApiError, validateOptionalDateInput } from '../src/utils/formValidation.js'
import { buildStockExportRow, formatStockTypeLabel, stockQuantityNumFmt } from '../src/utils/stockExportFormat.js'

describe('UAT-UX-02: Validasi tanggal opsional batas simpan', () => {
  it('mengizinkan tanggal benar-benar kosong untuk otomatis', () => {
    assert.equal(validateOptionalDateInput('', { badInput: false, label: 'tanggal batas simpan' }), '')
    assert.equal(validateOptionalDateInput('   ', { badInput: false, label: 'tanggal batas simpan' }), '')
  })

  it('menolak tanggal parsial/tidak lengkap (badInput=true)', () => {
    const msg = validateOptionalDateInput('', { badInput: true, label: 'tanggal batas simpan' })
    assert.match(msg, /Lengkapi tanggal batas simpan/)
  })

  it('menolak format rusak dan tanggal kalender mustahil serta menerima tanggal valid', () => {
    assert.match(validateOptionalDateInput('17-12-2026', { label: 'tanggal batas simpan' }), /Format tanggal batas simpan tidak valid/)
    assert.match(validateOptionalDateInput('2026-02-31', { label: 'tanggal batas simpan' }), /tidak valid/)
    assert.equal(validateOptionalDateInput('2026-12-25', { label: 'tanggal batas simpan' }), '')
  })
})

describe('UAT-UI-10: Format ekspor Excel stok numerik & bahasa Indonesia', () => {
  it('memformat angka bulat tanpa koma gantung dan desimal 1-3 digit secara tepat', () => {
    assert.equal(stockQuantityNumFmt(0), '#,##0')
    assert.equal(stockQuantityNumFmt(1), '#,##0')
    assert.equal(stockQuantityNumFmt(20), '#,##0')
    assert.equal(stockQuantityNumFmt(1000), '#,##0')
    assert.equal(stockQuantityNumFmt(1.5), '#,##0.0')
    assert.equal(stockQuantityNumFmt(0.25), '#,##0.00')
    assert.equal(stockQuantityNumFmt(0.015), '#,##0.000')
    assert.equal(stockQuantityNumFmt(null), undefined)
  })

  it('memetakan kode jenis ke label Indonesia dan menjaga sel workbook tetap bertipe Number', async () => {
    assert.equal(formatStockTypeLabel('masuk'), 'Stok masuk')
    assert.equal(formatStockTypeLabel('pakai'), 'Stok terpakai')
    assert.equal(formatStockTypeLabel('buang'), 'Bahan rusak')

    const rows = [
      { date: '2026-12-18', name: 'Ayam Fillet', type: 'masuk', quantity: 20, unit: 'kg', note: 'Belanja pagi' },
      { date: '2026-12-18', name: 'Kentang', type: 'pakai', quantity: 1.5, unit: 'kg', note: 'Masak' },
      { date: '2026-12-18', name: 'Tomat', type: 'buang', quantity: 0.015, unit: 'kg', note: 'Rusak' },
    ].map(buildStockExportRow)

    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Laporan Stok')
    ws.addRow(['Tanggal', 'Bahan baku', 'Jenis', 'Jumlah', 'Satuan', 'Catatan'])
    for (const r of rows) {
      const excelRow = ws.addRow(r)
      const qtyCell = excelRow.getCell(4)
      qtyCell.numFmt = stockQuantityNumFmt(qtyCell.value)
    }

    const buf = await wb.xlsx.writeBuffer()
    const readBack = new ExcelJS.Workbook()
    await readBack.xlsx.load(buf)
    const sheet = readBack.getWorksheet('Laporan Stok')

    assert.equal(sheet.getRow(2).getCell(3).value, 'Stok masuk')
    assert.equal(typeof sheet.getRow(2).getCell(4).value, 'number')
    assert.equal(sheet.getRow(2).getCell(4).value, 20)
    assert.equal(sheet.getRow(2).getCell(4).numFmt, '#,##0')

    assert.equal(sheet.getRow(3).getCell(3).value, 'Stok terpakai')
    assert.equal(typeof sheet.getRow(3).getCell(4).value, 'number')
    assert.equal(sheet.getRow(3).getCell(4).value, 1.5)
    assert.equal(sheet.getRow(3).getCell(4).numFmt, '#,##0.0')

    assert.equal(sheet.getRow(4).getCell(3).value, 'Bahan rusak')
    assert.equal(typeof sheet.getRow(4).getCell(4).value, 'number')
    assert.equal(sheet.getRow(4).getCell(4).value, 0.015)
    assert.equal(sheet.getRow(4).getCell(4).numFmt, '#,##0.000')
  })
})

describe('UAT-UX-11: Pemetaan pesan validasi formulir pengguna', () => {
  it('memetakan errors[] 400 dari server ke kolom formulir terkait', () => {
    const mapped = mapUserFormApiError({
      response: {
        data: {
          code: 'VALIDATION_ERROR',
          message: 'Data permintaan tidak valid',
          errors: [
            { field: 'full_name', message: 'Nama lengkap minimal 2 karakter' },
            { field: 'email', message: 'Format email tidak valid (contoh: nama@email.com)' },
          ],
        },
      },
    })
    assert.deepEqual(mapped.fieldErrors, {
      name: 'Nama lengkap minimal 2 karakter',
      email: 'Format email tidak valid (contoh: nama@email.com)',
    })
    assert.equal(mapped.formError, '')
  })

  it('memetakan konflik 409 username/email dan error koneksi', () => {
    const dupUser = mapUserFormApiError({
      response: { data: { code: 'USERNAME_ALREADY_EXISTS', message: 'Username sudah terdaftar' } },
    })
    assert.deepEqual(dupUser.fieldErrors, { username: 'Username sudah terdaftar' })

    const dupEmail = mapUserFormApiError({
      response: { data: { code: 'EMAIL_ALREADY_EXISTS', message: 'Email sudah digunakan oleh pengguna lain' } },
    })
    assert.deepEqual(dupEmail.fieldErrors, { email: 'Email sudah digunakan oleh pengguna lain' })

    const offline = mapUserFormApiError({ message: 'Network Error' })
    assert.deepEqual(offline.fieldErrors, {})
    assert.match(offline.formError, /Tidak dapat terhubung ke server/)
  })
})
