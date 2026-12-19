import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  analyzeReceiptRows,
  applyReceiptIngredientChange,
  applyReceiptQuantityChange,
  applyReceiptUnitCostChange,
  cancelPendingIngredientChange,
  computeAutoUnitCost,
  computeLineExpenseCents,
  computeReceiptTotals,
  confirmPendingIngredientChange,
  convertQuantity,
  isUnitCompatible,
  receiptRows,
  validateReceiptSubmission,
} from '../src/services/receiptStock.js'

const ACTIVE_INGREDIENTS = [
  { id: 'ing-ayam', name: 'Ayam Fillet', unit: 'kg', active: true },
  { id: 'ing-kentang', name: 'Kentang', unit: 'kg', active: true },
  { id: 'ing-susu', name: 'Susu Cair', unit: 'liter', active: true },
  { id: 'ing-air', name: 'Air Mineral Botol', unit: 'pcs', active: true },
  { id: 'ing-nonaktif', name: 'Bahan Lama', unit: 'kg', active: false },
]

describe('OCR UX: Konversi satuan pasti & larangan menebak', () => {
  it('mengonversi satuan identik, g<->kg, dan ml<->l secara tepat serta menolak tebak kemasan', () => {
    assert.equal(isUnitCompatible('kg', 'kg'), true)
    assert.equal(isUnitCompatible('gram', 'kg'), true)
    assert.equal(isUnitCompatible('ml', 'liter'), true)
    assert.equal(isUnitCompatible('botol', 'pcs'), true)
    assert.equal(isUnitCompatible('pcs', 'kg'), false)
    assert.equal(isUnitCompatible('pack', 'kg'), false)
    assert.equal(isUnitCompatible('pack', 'pcs'), false)
    assert.equal(isUnitCompatible('piring', 'kg'), false)

    assert.equal(convertQuantity(500, 'gram', 'kg'), 0.5)
    assert.equal(convertQuantity(250, 'ml', 'liter'), 0.25)
    assert.equal(convertQuantity(5, 'btl', 'pcs'), 5)
    assert.equal(convertQuantity(1, 'pcs', 'kg'), 0)
    assert.equal(convertQuantity(2, 'bungkus', 'kg'), 0)
    assert.equal(convertQuantity(2, 'pack', 'pcs'), 0)
  })
})

describe('OCR UX: Pemetaan hasil OCR, auto-fill kompatibel, & satuan berbeda', () => {
  it('mengisi otomatis saat satuan kompatibel, mengosongkan tanpa menebak saat beda satuan, dan mempertahankan baris tidak cocok', () => {
    const rows = receiptRows(
      [
        {
          raw_name: 'Kentang 500g',
          matched_ingredient_id: 'ing-kentang',
          qty: 500,
          unit: 'g',
          unit_price: 26.5,
          subtotal: 13250,
          confidence: 0.96,
        },
        {
          raw_name: 'Ayam HCC',
          matched_ingredient_id: 'ing-ayam',
          qty: 1,
          unit: 'pcs',
          unit_price: 95000,
          subtotal: 95000,
          confidence: 0.9,
        },
        {
          raw_name: 'Mamy Poko XXL',
          matched_ingredient_id: null,
          qty: 4,
          unit: 'pcs',
          unit_price: 230000,
          subtotal: 920000,
          confidence: 0.5,
        },
      ],
      ACTIVE_INGREDIENTS,
    )

    assert.equal(rows.length, 3)

    // Kentang 500 g -> 0.5 kg, unitCost = 13250 / 0.5 = 26500
    assert.equal(rows[0].itemId, 'ing-kentang')
    assert.equal(rows[0].quantity, '0.5')
    assert.equal(rows[0].unitCost, '26500')
    assert.equal(rows[0].detectedSubtotal, 13250)

    // Ayam HCC 1 pcs vs kg -> tidak menebak, metadata struk tersimpan utuh
    assert.equal(rows[1].itemId, 'ing-ayam')
    assert.equal(rows[1].quantity, '')
    assert.equal(rows[1].unitCost, '')
    assert.equal(rows[1].detectedQty, 1)
    assert.equal(rows[1].detectedUnit, 'pcs')
    assert.equal(rows[1].detectedSubtotal, 95000)

    // Mamy Poko tetap ada (tidak dihapus otomatis) dengan itemId kosong
    assert.equal(rows[2].itemId, '')
    assert.equal(rows[2].source, 'Mamy Poko XXL')
    assert.equal(rows[2].detectedSubtotal, 920000)
  })
})

describe('OCR UX: Auto-hitung harga konsisten dengan Backend Express & hormati edit manual', () => {
  it('menghitung unitCost half-up dari subtotal saat jumlah diisi dan tidak menimpa harga manual', () => {
    assert.equal(computeAutoUnitCost(95000, '2'), '47500')
    assert.equal(computeAutoUnitCost(10000, '3'), '3333.33')
    assert.equal(computeAutoUnitCost(0, '2'), '')
    assert.equal(computeAutoUnitCost(95000, '0'), '')

    // Parity BigInt Express: (qtyMilli * unitCostCents + 500n) / 1000n
    assert.equal(computeLineExpenseCents('2', '47500'), 9500000n)
    assert.equal(computeLineExpenseCents('3', '3333.33'), 999999n)
    assert.equal(computeLineExpenseCents('1.235', '12345.67'), 1524690n)

    const [ayamRow] = receiptRows(
      [{ raw_name: 'Ayam HCC', matched_ingredient_id: 'ing-ayam', qty: 1, unit: 'pcs', unit_price: 95000, subtotal: 95000, confidence: 0.9 }],
      ACTIVE_INGREDIENTS,
    )

    const afterQty = applyReceiptQuantityChange(ayamRow, '2')
    assert.equal(afterQty.quantity, '2')
    assert.equal(afterQty.unitCost, '47500')
    assert.equal(afterQty.autoCalculatedUnitCost, true)

    // User koreksi harga manual ke 50000 -> ubah jumlah ke 2.5 tidak menimpa harga manual
    const afterManualPrice = applyReceiptUnitCostChange(afterQty, '50000')
    assert.equal(afterManualPrice.unitCostEdited, true)
    assert.equal(afterManualPrice.autoCalculatedUnitCost, false)

    const afterQty2 = applyReceiptQuantityChange(afterManualPrice, '2.5')
    assert.equal(afterQty2.unitCost, '50000')
    assert.equal(computeReceiptTotals([afterQty2]).totalAmount, 125000)
  })
})

describe('OCR UX: Ganti dropdown bahan pertahankan input manual & minta konfirmasi saat satuan tidak kompatibel', () => {
  it('mengonversi ulang otomatis saat belum diedit manual (Mineral 5 pcs -> Air Mineral Botol)', () => {
    const [mineral] = receiptRows(
      [{ raw_name: 'Mineral', matched_ingredient_id: null, qty: 5, unit: 'pcs', unit_price: 9500, subtotal: 47500, confidence: 0.5 }],
      ACTIVE_INGREDIENTS,
    )
    const matched = applyReceiptIngredientChange(mineral, 'ing-air', ACTIVE_INGREDIENTS)
    assert.equal(matched.itemId, 'ing-air')
    assert.equal(matched.quantity, '5')
    assert.equal(matched.unitCost, '9500')
    assert.equal(matched.pendingIngredientChange, null)
  })

  it('mempertahankan input manual saat satuan sama dan meminta konfirmasi sebelum mereset saat satuan berbeda', () => {
    const [row0] = receiptRows(
      [{ raw_name: 'Ayam HCC', matched_ingredient_id: 'ing-ayam', qty: 1, unit: 'pcs', unit_price: 95000, subtotal: 95000, confidence: 0.9 }],
      ACTIVE_INGREDIENTS,
    )
    const edited = applyReceiptUnitCostChange(applyReceiptQuantityChange(row0, '2'), '48000')

    // Ganti ke bahan lain yang sama-sama kg -> nilai manual tetap utuh
    const sameUnit = applyReceiptIngredientChange(edited, 'ing-kentang', ACTIVE_INGREDIENTS)
    assert.equal(sameUnit.itemId, 'ing-kentang')
    assert.equal(sameUnit.quantity, '2')
    assert.equal(sameUnit.unitCost, '48000')
    assert.equal(sameUnit.pendingIngredientChange, null)

    // Ganti ke bahan bersatuan pcs -> TIDAK langsung mereset, melainkan menyimpan pendingIngredientChange
    const incompatible = applyReceiptIngredientChange(sameUnit, 'ing-air', ACTIVE_INGREDIENTS)
    assert.equal(incompatible.itemId, 'ing-kentang')
    assert.equal(incompatible.quantity, '2')
    assert.equal(incompatible.unitCost, '48000')
    assert.deepEqual(incompatible.pendingIngredientChange, {
      nextItemId: 'ing-air',
      nextName: 'Air Mineral Botol',
      prevUnit: 'kg',
      nextUnit: 'pcs',
    })

    // Batal -> tetap pertahankan bahan & input manual
    const cancelled = cancelPendingIngredientChange(incompatible)
    assert.equal(cancelled.pendingIngredientChange, null)
    assert.equal(cancelled.itemId, 'ing-kentang')
    assert.equal(cancelled.quantity, '2')

    // Konfirmasi ubah -> berpindah ke ing-air dan memakai ulang bacaan OCR (1 pcs Rp95.000)
    const confirmed = confirmPendingIngredientChange(incompatible, ACTIVE_INGREDIENTS)
    assert.equal(confirmed.itemId, 'ing-air')
    assert.equal(confirmed.quantity, '1')
    assert.equal(confirmed.unitCost, '95000')
    assert.equal(confirmed.pendingIngredientChange, null)
  })
})

describe('OCR UX: 5 indikator baris & validasi ketat sebelum konfirmasi', () => {
  it('mendeteksi unmatched, unit_mismatch, zero_price, low_confidence, dan duplicate_ingredient', () => {
    const rows = receiptRows(
      [
        { raw_name: 'Ayam HCC', matched_ingredient_id: 'ing-ayam', qty: 1, unit: 'pcs', unit_price: 95000, subtotal: 95000, confidence: 0.9 },
        { raw_name: 'Ayam O/K', matched_ingredient_id: 'ing-ayam', qty: 1, unit: 'pcs', unit_price: 0, subtotal: 0, confidence: 0.6 },
        { raw_name: 'Mamy Poko', matched_ingredient_id: null, qty: 4, unit: 'pcs', unit_price: 230000, subtotal: 920000, confidence: 0.5 },
      ],
      ACTIVE_INGREDIENTS,
    )

    const { rowStates, unmatchedCount, attentionCount } = analyzeReceiptRows(rows, ACTIVE_INGREDIENTS)
    assert.equal(unmatchedCount, 1)
    assert.equal(attentionCount, 3)

    const codes0 = rowStates[0].badges.map(b => b.code)
    assert.ok(codes0.includes('unit_mismatch'))
    assert.ok(codes0.includes('duplicate_ingredient'))

    const codes1 = rowStates[1].badges.map(b => b.code)
    assert.ok(codes1.includes('unit_mismatch'))
    assert.ok(codes1.includes('zero_price'))
    assert.ok(codes1.includes('low_confidence'))
    assert.ok(codes1.includes('duplicate_ingredient'))

    const codes2 = rowStates[2].badges.map(b => b.code)
    assert.ok(codes2.includes('unmatched'))
    assert.ok(codes2.includes('zero_price'))
    assert.ok(codes2.includes('low_confidence'))
  })

  it('memblokir konfirmasi jika form kosong, bahan tidak cocok, jumlah/harga tidak valid, atau pending change belum dikonfirmasi', () => {
    assert.match(
      validateReceiptSubmission({ rows: [], date: '2026-12-19', today: '2026-12-19', ingredients: ACTIVE_INGREDIENTS }),
      /Minimal 1 bahan baku/,
    )
    assert.match(
      validateReceiptSubmission({
        rows: [{ itemId: '', quantity: '1', unitCost: '10000' }],
        date: '2026-12-19',
        today: '2026-12-19',
        ingredients: ACTIVE_INGREDIENTS,
      }),
      /pilih bahan baku/,
    )
    assert.match(
      validateReceiptSubmission({
        rows: [{ itemId: 'ing-ayam', quantity: '0', unitCost: '48000' }],
        date: '2026-12-19',
        today: '2026-12-19',
        ingredients: ACTIVE_INGREDIENTS,
      }),
      /jumlah yang valid/,
    )
    assert.match(
      validateReceiptSubmission({
        rows: [{ itemId: 'ing-ayam', quantity: '2', unitCost: '' }],
        date: '2026-12-19',
        today: '2026-12-19',
        ingredients: ACTIVE_INGREDIENTS,
      }),
      /harga per satuan/,
    )
    assert.match(
      validateReceiptSubmission({
        rows: [{ itemId: 'ing-ayam', quantity: '2', unitCost: '48000', pendingIngredientChange: { nextItemId: 'ing-air' } }],
        date: '2026-12-19',
        today: '2026-12-19',
        ingredients: ACTIVE_INGREDIENTS,
      }),
      /selesaikan konfirmasi perubahan bahan/,
    )
    assert.equal(
      validateReceiptSubmission({
        rows: [{ itemId: 'ing-ayam', quantity: '2', unitCost: '48000' }],
        date: '2026-12-19',
        today: '2026-12-19',
        ingredients: ACTIVE_INGREDIENTS,
      }),
      '',
    )
  })
})
