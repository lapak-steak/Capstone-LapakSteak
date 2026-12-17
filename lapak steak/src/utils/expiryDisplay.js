const WITA_OFFSET_MS = 8 * 60 * 60 * 1000
const dateMediumId = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })

export function addCalendarDays(dateString, days) {
  const [year, month, day] = String(dateString).split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day + days))
  const y = String(utc.getUTCFullYear()).padStart(4, '0')
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const d = String(utc.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function inclusiveDateToExpiryIso(dateString) {
  return addCalendarDays(dateString, 1) + 'T00:00:00+08:00'
}

function toWitaShiftedDate(isoValue) {
  const date = isoValue instanceof Date ? isoValue : new Date(isoValue)
  if (Number.isNaN(date.getTime())) return null
  return new Date(date.getTime() + WITA_OFFSET_MS)
}

export function isWitaMidnightExclusive(isoValue) {
  const wita = toWitaShiftedDate(isoValue)
  if (!wita) return false
  return wita.getUTCHours() === 0
    && wita.getUTCMinutes() === 0
    && wita.getUTCSeconds() === 0
    && wita.getUTCMilliseconds() === 0
}

export function getBatchUsableDateWita(isoValue) {
  const wita = toWitaShiftedDate(isoValue)
  if (!wita) return ''
  const y = String(wita.getUTCFullYear()).padStart(4, '0')
  const m = String(wita.getUTCMonth() + 1).padStart(2, '0')
  const d = String(wita.getUTCDate()).padStart(2, '0')
  const dateStr = `${y}-${m}-${d}`
  return isWitaMidnightExclusive(isoValue) ? addCalendarDays(dateStr, -1) : dateStr
}

export function formatBatchExpiry(isoValue, fallbackTimeFormatter) {
  if (!isoValue) return '—'
  if (isWitaMidnightExclusive(isoValue)) {
    const usableDate = getBatchUsableDateWita(isoValue)
    return `s.d. ${dateMediumId.format(new Date(usableDate + 'T00:00:00Z'))} (23.59 WITA)`
  }
  return fallbackTimeFormatter ? fallbackTimeFormatter(isoValue) : String(isoValue)
}
