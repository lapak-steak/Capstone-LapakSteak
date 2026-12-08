import { authenticatedRequest } from './authService'
import { OWNER, EMPLOYEE } from './access'

function mapUser(user) {
  return { id: user.id, name: user.full_name, username: user.username, email: user.email, role: user.role === 'owner' ? OWNER : EMPLOYEE, active: user.is_active }
}

export async function listUsers() {
  const users = []
  let page = 1
  let pages
  do {
    const response = await authenticatedRequest({ method: 'get', url: '/api/v1/users', params: { page, limit: 100 } })
    if (!Array.isArray(response.data?.data) || !Number.isInteger(response.data?.meta?.total_pages)) throw new Error('Respons daftar pengguna tidak valid.')
    users.push(...response.data.data.map(mapUser))
    pages = response.data.meta.total_pages
    page += 1
  } while (page <= pages)
  return users
}

export async function createUser(values, requestId) {
  await authenticatedRequest({
    method: 'post', url: '/api/v1/users', headers: { 'Idempotency-Key': requestId },
    data: { username: values.username.trim().toLowerCase(), password: values.password, full_name: values.name.trim(), email: values.email.trim() || null, role: 'staff' },
  })
}

export async function updateUser(id, values) {
  const { data } = await authenticatedRequest({ method: 'patch', url: '/api/v1/users/' + encodeURIComponent(id), data: values })
  return mapUser(data.data)
}
