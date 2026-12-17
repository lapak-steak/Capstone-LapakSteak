const { InvariantError } = require('../exceptions');

const ID_QTY_FORMATTER = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

const UNIT_CONVERSIONS = Object.freeze({
  kg: Object.freeze({
    kg: 0,
    kilogram: 0,
    g: 3,
    gr: 3,
    gram: 3,
  }),
  liter: Object.freeze({
    liter: 0,
    l: 0,
    ml: 3,
    mililiter: 3,
  }),
  l: Object.freeze({
    l: 0,
    liter: 0,
    ml: 3,
    mililiter: 3,
  }),
});

function toDecimalString(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new InvariantError('Nilai angka tidak valid');
    }
    const str = String(value);
    if (/[eE]/.test(str)) {
      const fixed = value.toFixed(12);
      return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
    }
    return str;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
      throw new InvariantError('Format angka desimal tidak valid');
    }
    return trimmed;
  }

  throw new InvariantError('Nilai angka wajib berupa number atau string desimal');
}

function toScaledInt(value, scale = 3, shiftLeft = 0) {
  const raw = toDecimalString(value);
  const isNegative = raw.startsWith('-');
  const unsigned = raw.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');

  const combinedDigits = `${intPartRaw}${fracPartRaw}`;
  const decimalPos = intPartRaw.length - shiftLeft;

  let shiftedInt;
  let shiftedFrac;

  if (decimalPos <= 0) {
    shiftedInt = '0';
    shiftedFrac = `${'0'.repeat(Math.abs(decimalPos))}${combinedDigits}`;
  } else if (decimalPos >= combinedDigits.length) {
    shiftedInt = `${combinedDigits}${'0'.repeat(decimalPos - combinedDigits.length)}`;
    shiftedFrac = '';
  } else {
    shiftedInt = combinedDigits.slice(0, decimalPos);
    shiftedFrac = combinedDigits.slice(decimalPos);
  }

  const paddedFrac = shiftedFrac.padEnd(scale + 1, '0');
  const keptFrac = paddedFrac.slice(0, scale);
  const nextDigit = Number(paddedFrac[scale] || '0');

  let scaled = Number(`${shiftedInt}${keptFrac}`);
  if (nextDigit >= 5) {
    scaled += 1;
  }

  if (!Number.isSafeInteger(scaled)) {
    throw new InvariantError('Nilai angka melebihi batas presisi yang didukung');
  }

  if (scaled === 0) {
    return 0;
  }

  return isNegative ? -scaled : scaled;
}

function formatScaledInt(scaledInt, scale = 3) {
  if (!Number.isSafeInteger(scaledInt)) {
    throw new InvariantError('Nilai integer berskala tidak valid');
  }

  const isNegative = scaledInt < 0;
  const absStr = String(Math.abs(scaledInt)).padStart(scale + 1, '0');
  const intPart = absStr.slice(0, absStr.length - scale);
  const fracPart = absStr.slice(absStr.length - scale);
  const sign = isNegative ? '-' : '';

  return scale > 0 ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
}

function toMilliUnits(value) {
  return toScaledInt(value, 3, 0);
}

function fromMilliUnits(milliUnits) {
  return formatScaledInt(milliUnits, 3);
}

function formatDecimal(value, decimals = 3) {
  if (value === null || value === undefined) {
    return null;
  }
  const scaled = toScaledInt(value, decimals, 0);
  return formatScaledInt(scaled, decimals);
}

function formatMoney(value) {
  return formatDecimal(value, 2);
}

function formatQtyId(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    throw new InvariantError('Nilai kuantitas tidak boleh kosong');
  }
  const scaled = toScaledInt(value, 3, 0);
  return ID_QTY_FORMATTER.format(scaled / 1000);
}

function resolveUnitShift(baseUnit, inputUnit) {
  const normalizedBase = String(baseUnit || '').trim().toLowerCase();
  if (!normalizedBase) {
    throw new InvariantError('Satuan dasar bahan baku wajib tersedia');
  }

  if (inputUnit === undefined || inputUnit === null || String(inputUnit).trim() === '') {
    return 0;
  }

  const normalizedInput = String(inputUnit).trim().toLowerCase();
  if (normalizedInput === normalizedBase) {
    return 0;
  }

  const allowedMap = UNIT_CONVERSIONS[normalizedBase];
  if (allowedMap && Object.prototype.hasOwnProperty.call(allowedMap, normalizedInput)) {
    return allowedMap[normalizedInput];
  }

  throw new InvariantError(
    `Satuan input '${inputUnit}' tidak kompatibel dengan satuan dasar '${baseUnit}'`,
    { code: 'INVALID_UNIT_CONVERSION' },
  );
}

function normalizeQuantity(qty, baseUnit, inputUnit) {
  const shiftLeft = resolveUnitShift(baseUnit, inputUnit);
  const milliUnits = toScaledInt(qty, 3, shiftLeft);

  if (milliUnits <= 0) {
    throw new InvariantError(
      'Kuantitas harus lebih besar dari 0 setelah konversi satuan (presisi 3 desimal)',
      { code: 'VALIDATION_ERROR' },
    );
  }

  return {
    milliUnits,
    normalizedQty: fromMilliUnits(milliUnits),
    baseUnit: String(baseUnit).trim().toLowerCase(),
  };
}

module.exports = {
  toMilliUnits,
  fromMilliUnits,
  formatDecimal,
  formatMoney,
  formatQtyId,
  normalizeQuantity,
};