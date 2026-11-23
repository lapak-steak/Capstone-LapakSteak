export const OWNER = 'Pemilik Usaha'
export const EMPLOYEE = 'Karyawan'
export const roles = [OWNER, EMPLOYEE]

const employeePages = new Set(['/', '/kasir', '/bahan-baku', '/catat-stok', '/fifo', '/rencana-belanja', '/prediksi-belanja', '/bantuan'])

export function canOpen(session, path) {
  if (session.role === OWNER) return true
  const route = path.replace(/\/+$/, '').toLowerCase() || '/'
  return session.role === EMPLOYEE && (employeePages.has(route)
    || /^\/catat-stok\/(?:baru\/(?:masuk|pakai|buang)|[^/]+)$/.test(route))
}
