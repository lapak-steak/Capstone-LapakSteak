export const OWNER = 'Pemilik Usaha'
export const EMPLOYEE = 'Karyawan'
export const roles = [OWNER, EMPLOYEE]

export function canOpen(session, path) {
  if (session.role === OWNER) return true
  const route = path.replace(/\/+$/, '').toLowerCase() || '/'
  return session.role === EMPLOYEE && (route === '/kasir' || route === '/kasir/menu' || route === '/bantuan')
}
