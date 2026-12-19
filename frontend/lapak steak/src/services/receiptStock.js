const unitAliases = {
  gram: 'g',
  gr: 'g',
  grm: 'g',
  kgs: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  liter: 'l',
  ltr: 'l',
  lt: 'l',
  mililiter: 'ml',
  cc: 'ml',
  pak: 'pack',
  pck: 'pack',
  bks: 'pack',
  bungkus: 'pack',
  pouch: 'pack',
  pc: 'pcs',
  piece: 'pcs',
  pieces: 'pcs',
  buah: 'pcs',
  bh: 'pcs',
  butir: 'pcs',
  biji: 'pcs',
  botol: 'pcs',
  btl: 'pcs',
}

export const MAX_RECEIPT_QTY_MILLI = 9999999000n
export const MAX_RECEIPT_UNIT_COST_CENTS = 999999999900n
export const MAX_RECEIPT_TOTAL_CENTS = 999999999999n
export const LOW_CONFIDENCE_THRESHOLD = 0.75

export function unitName(value = '') {
  const key = String(value ?? '').trim().toLowerCase()
  return unitAliases[key] ?? key
}

export function isUnitCompatible(source, target) {
  const from = unitName(source)
  const to = unitName(target)
  if (!from || !to) return false
  if (from === to) return true
  return (
    (from === 'g' && to === 'kg') ||
    (from === 'kg' && to === 'g') ||
    (from === 'ml' && to === 'l') ||
    (from === 'l' && to === 'ml')
  )
}

export function convertQuantity(quantity, source, target) {
  const numeric = Number(quantity)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  const from = unitName(source)
  const to = unitName(target)
  if (!from || !to) return 0
  if (from === to) return numeric
  if ((from === 'g' && to === 'kg') || (from === 'ml' && to === 'l')) return numeric / 1000
  if ((from === 'kg' && to === 'g') || (from === 'l' && to === 'ml')) return numeric * 1000
  return 0
}

function parseScaledBigInt(value, scaleDigits) {
  if (value === null || value === undefined) return null
  const raw = typeof value === 'number'
    ? (Number.isFinite(value) ? value.toFixed(scaleDigits + 4) : '')
    : String(value).trim().replace(',', '.')
  if (!raw || raw.startsWith('-')) return null

  let normalized = raw
  if (/e/i.test(normalized)) {
    const asNumber = Number(normalized)
    if (!Number.isFinite(asNumber) || asNumber < 0) return null
    normalized = asNumber.toFixed(scaleDigits + 4)
  }

  const match = normalized.match(/^(\d+)(?:\.(\d+))?$/)
  if (!match) return null

  const wholePart = BigInt(match[1])
  const fracRaw = match[2] || ''
  const scaleFactor = 10n ** BigInt(scaleDigits)
  const padded = fracRaw.padEnd(scaleDigits + 1, '0')
  const kept = BigInt(padded.slice(0, scaleDigits) || '0')
  const nextDigit = Number(padded[scaleDigits] || '0')
  return wholePart * scaleFactor + kept + (nextDigit >= 5 ? 1n : 0n)
}

export function toQtyMilli(value) {
  return parseScaledBigInt(value, 3)
}

export function toMoneyCents(value) {
  return parseScaledBigInt(value, 2)
}

export function formatScaledInput(scaledBigInt, scaleDigits) {
  if (scaledBigInt === null || scaledBigInt === undefined) return ''
  const factor = 10n ** BigInt(scaleDigits)
  const whole = scaledBigInt / factor
  const frac = scaledBigInt % factor
  if (frac === 0n) return whole.toString()
  const fracText = frac.toString().padStart(scaleDigits, '0').replace(/0+$/, '')
  return `${whole.toString()}.${fracText}`
}

// Konsisten dengan Express aiRepository.js computeLineExpenseCents: (qtyMilli * unitCostCents + 500n) / 1000n
export function computeLineExpenseCents(quantity, unitCost) {
  const qtyMilli = toQtyMilli(quantity)
  const unitCostCents = toMoneyCents(unitCost)
  if (qtyMilli === null || qtyMilli <= 0n || unitCostCents === null || unitCostCents < 0n) {
    return 0n
  }
  return (qtyMilli * unitCostCents + 500n) / 1000n
}

export function computeReceiptTotals(rows = []) {
  let totalCents = 0n
  for (const row of rows) {
    totalCents += computeLineExpenseCents(row.quantity, row.unitCost)
  }
  return {
    totalCents,
    totalAmount: Number(totalCents) / 100,
    exceedsMax: totalCents > MAX_RECEIPT_TOTAL_CENTS,
  }
}

export function computeAutoUnitCost(subtotal, quantity) {
  const subtotalCents = toMoneyCents(subtotal)
  const qtyMilli = toQtyMilli(quantity)
  if (
    subtotalCents === null ||
    subtotalCents <= 0n ||
    qtyMilli === null ||
    qtyMilli < 1n ||
    qtyMilli > MAX_RECEIPT_QTY_MILLI
  ) {
    return ''
  }
  const unitCostCents = (2n * subtotalCents * 1000n + qtyMilli) / (2n * qtyMilli)
  if (unitCostCents < 0n || unitCostCents > MAX_RECEIPT_UNIT_COST_CENTS) {
    return ''
  }
  return formatScaledInput(unitCostCents, 2)
}

function buildActiveMap(ingredients = []) {
  return new Map(ingredients.filter(item => item.active).map(item => [item.id, item]))
}

function deriveFromDetected(detectedQty, detectedUnit, detectedSubtotal, ingredient) {
  if (!ingredient || !(detectedQty > 0) || !isUnitCompatible(detectedUnit, ingredient.unit)) {
    return { quantity: '', unitCost: '', autoCalculatedUnitCost: false }
  }
  const converted = convertQuantity(detectedQty, detectedUnit, ingredient.unit)
  const qtyMilli = toQtyMilli(converted)
  if (qtyMilli === null || qtyMilli < 1n || qtyMilli > MAX_RECEIPT_QTY_MILLI) {
    return { quantity: '', unitCost: '', autoCalculatedUnitCost: false }
  }
  const quantity = formatScaledInput(qtyMilli, 3)
  const unitCost = detectedSubtotal > 0 ? computeAutoUnitCost(detectedSubtotal, quantity) : ''
  return {
    quantity,
    unitCost,
    autoCalculatedUnitCost: Boolean(quantity && unitCost),
  }
}

export function receiptRows(items = [], ingredients = []) {
  const active = buildActiveMap(ingredients)
  return items.map(item => {
    const ingredient = active.get(item.matched_ingredient_id)
    const detectedQty = Number(item.qty) > 0 && Number.isFinite(Number(item.qty)) ? Number(item.qty) : 0
    const detectedUnit = String(item.unit ?? '').trim()
    const detectedUnitPrice =
      Number(item.unit_price) >= 0 && Number.isFinite(Number(item.unit_price)) ? Number(item.unit_price) : 0
    const rawSubtotal = Number(item.subtotal)
    const detectedSubtotal =
      rawSubtotal > 0 && Number.isFinite(rawSubtotal)
        ? Number(rawSubtotal.toFixed(2))
        : detectedQty > 0 && detectedUnitPrice > 0
          ? Number(computeLineExpenseCents(detectedQty, detectedUnitPrice)) / 100
          : 0
    const confidence =
      item.confidence === null || item.confidence === undefined || !Number.isFinite(Number(item.confidence))
        ? null
        : Number(item.confidence)

    const derived = deriveFromDetected(detectedQty, detectedUnit, detectedSubtotal, ingredient)

    return {
      source: String(item.raw_name ?? '').trim(),
      detectedQty,
      detectedUnit,
      detectedUnitPrice,
      detectedSubtotal,
      confidence,
      itemId: ingredient?.id ?? '',
      quantity: derived.quantity,
      unitCost: derived.unitCost,
      quantityEdited: false,
      unitCostEdited: false,
      autoCalculatedUnitCost: derived.autoCalculatedUnitCost,
      pendingIngredientChange: null,
    }
  })
}

export function applyReceiptQuantityChange(row, nextQuantity) {
  const raw = String(nextQuantity ?? '')
  const next = {
    ...row,
    quantity: raw,
    quantityEdited: true,
    pendingIngredientChange: null,
  }

  if (!row.unitCostEdited && row.detectedSubtotal > 0) {
    if (!raw.trim()) {
      next.unitCost = ''
      next.autoCalculatedUnitCost = false
    } else {
      const autoCost = computeAutoUnitCost(row.detectedSubtotal, raw)
      next.unitCost = autoCost
      next.autoCalculatedUnitCost = Boolean(autoCost)
    }
  }

  return next
}

export function applyReceiptUnitCostChange(row, nextUnitCost) {
  return {
    ...row,
    unitCost: String(nextUnitCost ?? ''),
    unitCostEdited: true,
    autoCalculatedUnitCost: false,
    pendingIngredientChange: null,
  }
}

export function applyReceiptIngredientChange(row, nextItemId, ingredients = []) {
  const active = buildActiveMap(ingredients)
  const prevIngredient = active.get(row.itemId)
  const nextIngredient = active.get(nextItemId)

  const hasManualQuantity = Boolean(row.quantityEdited && String(row.quantity ?? '').trim() !== '')
  const hasManualUnitCost = Boolean(row.unitCostEdited && String(row.unitCost ?? '').trim() !== '')
  const hasManualInput = hasManualQuantity || hasManualUnitCost

  // Jika belum ada input manual, lakukan konversi ulang otomatis dari data bacaan OCR
  if (!hasManualInput) {
    const derived = deriveFromDetected(
      row.detectedQty,
      row.detectedUnit,
      row.detectedSubtotal,
      nextIngredient,
    )
    return {
      ...row,
      itemId: nextIngredient?.id ?? '',
      quantity: derived.quantity,
      unitCost: derived.unitCost,
      autoCalculatedUnitCost: derived.autoCalculatedUnitCost,
      pendingIngredientChange: null,
    }
  }

  // User sudah mengisi manual: pertahankan saat dropdown dikosongkan atau bahan sebelumnya belum dipilih
  if (!nextIngredient || !prevIngredient) {
    return {
      ...row,
      itemId: nextIngredient?.id ?? '',
      pendingIngredientChange: null,
    }
  }

  const prevUnit = unitName(prevIngredient.unit)
  const nextUnit = unitName(nextIngredient.unit)

  // Satuan identik -> pertahankan input manual 100%
  if (prevUnit === nextUnit) {
    return {
      ...row,
      itemId: nextIngredient.id,
      pendingIngredientChange: null,
    }
  }

  // Satuan metrik kompatibel pasti (g<->kg, ml<->l) -> konversi input manual tanpa kehilangan data
  if (isUnitCompatible(prevUnit, nextUnit)) {
    const convertedQty = hasManualQuantity
      ? convertQuantity(row.quantity, prevUnit, nextUnit)
      : 0
    const nextQtyMilli = convertedQty > 0 ? toQtyMilli(convertedQty) : null
    const nextQuantity =
      nextQtyMilli !== null && nextQtyMilli >= 1n && nextQtyMilli <= MAX_RECEIPT_QTY_MILLI
        ? formatScaledInput(nextQtyMilli, 3)
        : row.quantity

    let nextUnitCost = row.unitCost
    let autoCalculatedUnitCost = row.autoCalculatedUnitCost
    if (hasManualUnitCost) {
      const factor = (prevUnit === 'g' && nextUnit === 'kg') || (prevUnit === 'ml' && nextUnit === 'l') ? 1000 : 0.001
      const adjusted = Number(row.unitCost) * factor
      const adjustedCents = Number.isFinite(adjusted) ? toMoneyCents(adjusted) : null
      if (adjustedCents !== null && adjustedCents <= MAX_RECEIPT_UNIT_COST_CENTS) {
        nextUnitCost = formatScaledInput(adjustedCents, 2)
      }
    } else if (row.detectedSubtotal > 0 && nextQuantity) {
      nextUnitCost = computeAutoUnitCost(row.detectedSubtotal, nextQuantity)
      autoCalculatedUnitCost = Boolean(nextUnitCost)
    }

    return {
      ...row,
      itemId: nextIngredient.id,
      quantity: nextQuantity,
      unitCost: nextUnitCost,
      autoCalculatedUnitCost,
      pendingIngredientChange: null,
    }
  }

  // Satuan tidak kompatibel (misal kg <-> pcs) padahal user sudah mengisi manual -> minta konfirmasi dulu
  return {
    ...row,
    pendingIngredientChange: {
      nextItemId: nextIngredient.id,
      nextName: nextIngredient.name,
      prevUnit: prevIngredient.unit,
      nextUnit: nextIngredient.unit,
    },
  }
}

export function confirmPendingIngredientChange(row, ingredients = []) {
  const pending = row.pendingIngredientChange
  if (!pending) return row
  const active = buildActiveMap(ingredients)
  const nextIngredient = active.get(pending.nextItemId)
  const derived = deriveFromDetected(
    row.detectedQty,
    row.detectedUnit,
    row.detectedSubtotal,
    nextIngredient,
  )
  return {
    ...row,
    itemId: nextIngredient?.id ?? '',
    quantity: derived.quantity,
    unitCost: derived.unitCost,
    quantityEdited: false,
    unitCostEdited: false,
    autoCalculatedUnitCost: derived.autoCalculatedUnitCost,
    pendingIngredientChange: null,
  }
}

export function cancelPendingIngredientChange(row) {
  if (!row.pendingIngredientChange) return row
  return {
    ...row,
    pendingIngredientChange: null,
  }
}

export function analyzeReceiptRows(rows = [], ingredients = []) {
  const active = buildActiveMap(ingredients)
  const counts = new Map()
  for (const row of rows) {
    if (row.itemId) {
      counts.set(row.itemId, (counts.get(row.itemId) || 0) + 1)
    }
  }

  const rowStates = rows.map(row => {
    const ingredient = active.get(row.itemId) || null
    const badges = []
    const hints = []
    const hasOcrSource = Boolean(row.source)
    const isUnmatched = !row.itemId && hasOcrSource
    const hasUnitMismatch = Boolean(
      ingredient &&
      row.detectedQty > 0 &&
      row.detectedUnit &&
      !isUnitCompatible(row.detectedUnit, ingredient.unit),
    )
    const qtyEmpty = String(row.quantity ?? '').trim() === ''
    const costEmpty = String(row.unitCost ?? '').trim() === ''
    const costCents = costEmpty ? null : toMoneyCents(row.unitCost)
    const isZeroOrEmptyPrice = costEmpty || costCents === null || costCents === 0n
    const isLowConfidence = row.confidence !== null && row.confidence < LOW_CONFIDENCE_THRESHOLD
    const isDuplicateIngredient = Boolean(row.itemId && (counts.get(row.itemId) || 0) > 1)

    if (isUnmatched) {
      badges.push({ code: 'unmatched', label: 'Bahan tidak cocok', tone: 'danger' })
      hints.push('Pilih bahan baku yang sesuai jika ini bahan dapur, atau hapus baris jika bukan bahan dapur.')
    }

    if (hasUnitMismatch) {
      badges.push({
        code: 'unit_mismatch',
        label: `Satuan berbeda (${row.detectedUnit} → ${ingredient.unit})`,
        tone: 'orange',
      })
      if (row.detectedSubtotal > 0) {
        hints.push(
          `Satuan di struk (${row.detectedUnit}) berbeda dengan satuan stok (${ingredient.unit}). Masukkan jumlah aktual dalam ${ingredient.unit}, lalu harga per ${ingredient.unit} akan dihitung otomatis dari subtotal struk.`,
        )
      } else {
        hints.push(
          `Satuan di struk (${row.detectedUnit}) berbeda dengan satuan stok (${ingredient.unit}). Masukkan jumlah aktual dalam ${ingredient.unit} dan harga per ${ingredient.unit}.`,
        )
      }
    }

    if (isZeroOrEmptyPrice && (!hasUnitMismatch || !qtyEmpty || (hasOcrSource && row.detectedSubtotal <= 0))) {
      badges.push({
        code: 'zero_price',
        label: costEmpty ? 'Harga belum diisi' : 'Harga Rp 0',
        tone: 'neutral',
      })
      hints.push('Isi harga per satuan bila ingin pengeluaran tercatat di Keuangan.')
    }

    if (isLowConfidence) {
      badges.push({ code: 'low_confidence', label: 'Hasil OCR meragukan', tone: 'orange' })
      hints.push('Pembacaan struk kurang yakin. Cocokkan nama, jumlah, dan harga dengan struk fisik.')
    }

    if (isDuplicateIngredient) {
      badges.push({ code: 'duplicate_ingredient', label: 'Bahan sama di baris lain', tone: 'orange' })
      hints.push('Bahan ini muncul lebih dari satu baris. Pastikan stok tidak tercatat ganda.')
    }

    return {
      ingredient,
      badges,
      hints,
      isUnmatched,
      hasUnitMismatch,
      isZeroOrEmptyPrice,
      isLowConfidence,
      isDuplicateIngredient,
      needsAttention: badges.length > 0 || Boolean(row.pendingIngredientChange),
    }
  })

  return {
    rowStates,
    unmatchedCount: rowStates.filter(state => state.isUnmatched).length,
    attentionCount: rowStates.filter(state => state.needsAttention).length,
  }
}

export function validateReceiptSubmission({ rows = [], date = '', today = '', ingredients = [] }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
    return 'Tanggal penerimaan wajib diisi dengan format yang valid.'
  }
  if (today && date > today) {
    return 'Tanggal penerimaan tidak boleh melebihi hari ini (WITA).'
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return 'Minimal 1 bahan baku wajib diisi sebelum mengonfirmasi struk.'
  }
  if (rows.length > 100) {
    return 'Maksimal 100 baris bahan dalam satu struk.'
  }

  const active = buildActiveMap(ingredients)

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const label = `Bahan ${i + 1}`

    if (row.pendingIngredientChange) {
      return `${label}: selesaikan konfirmasi perubahan bahan terlebih dahulu.`
    }
    if (!row.itemId || !active.has(row.itemId)) {
      return `${label}: pilih bahan baku yang aktif, atau hapus baris jika bukan bahan dapur.`
    }

    const qtyMilli = toQtyMilli(row.quantity)
    if (qtyMilli === null || qtyMilli < 1n || qtyMilli > MAX_RECEIPT_QTY_MILLI) {
      return `${label}: isi jumlah yang valid (minimal 0,001).`
    }

    const rawCost = String(row.unitCost ?? '').trim()
    const costCents = rawCost === '' ? null : toMoneyCents(rawCost)
    if (costCents === null || costCents < 0n || costCents > MAX_RECEIPT_UNIT_COST_CENTS) {
      return `${label}: isi harga per satuan yang valid (minimal Rp 0).`
    }
  }

  const totals = computeReceiptTotals(rows)
  if (totals.exceedsMax) {
    return 'Total pengeluaran melebihi batas maksimum yang diizinkan.'
  }

  return ''
}
