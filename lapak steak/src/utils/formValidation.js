const USER_FIELD_MAP = {
  full_name: 'name',
  username: 'username',
  email: 'email',
  password: 'password',
}

export function validateOptionalDateInput(value, { badInput = false, label = 'tanggal' } = {}) {
  if (badInput) {
    return `Lengkapi ${label} (hari, bulan, dan tahun) atau kosongkan seluruhnya untuk memakai bawaan otomatis.`
  }
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `Format ${label} tidak valid. Pilih tanggal yang lengkap atau kosongkan.`
  }
  const [year, month, day] = trimmed.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() + 1 !== month
    || date.getUTCDate() !== day
  ) {
    return `Tanggal pada ${label} tidak valid. Periksa kembali hari, bulan, dan tahun.`
  }
  return ''
}

export function mapUserFormApiError(error) {
  const data = error?.response?.data
  const fieldErrors = {}
  const otherMessages = []

  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    for (const entry of data.errors) {
      const message = typeof entry?.message === 'string' ? entry.message.trim() : ''
      if (!message) continue
      const mappedKey = Object.hasOwn(USER_FIELD_MAP, entry.field) ? USER_FIELD_MAP[entry.field] : null
      if (mappedKey) {
        if (!fieldErrors[mappedKey]) fieldErrors[mappedKey] = message
      } else {
        otherMessages.push(message)
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      return { fieldErrors, formError: otherMessages[0] || '' }
    }
    if (otherMessages.length > 0) {
      return { fieldErrors, formError: otherMessages[0] }
    }
  }

  const fallbackMsg = data?.message
    || (error?.response ? error.message : 'Tidak dapat terhubung ke server. Periksa koneksi backend.')

  if (data?.code === 'USERNAME_ALREADY_EXISTS') {
    return { fieldErrors: { username: fallbackMsg }, formError: '' }
  }
  if (data?.code === 'EMAIL_ALREADY_EXISTS') {
    return { fieldErrors: { email: fallbackMsg }, formError: '' }
  }
  return { fieldErrors, formError: fallbackMsg }
}
