import { api } from './api'
import { OWNER, EMPLOYEE } from './access'
import { clearXaiCache } from './xaiCache'

const key = 'lapak-steak:backend-auth'

function storedAuth() {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const value = JSON.parse(storage.getItem(key))
      if (value?.accessToken && value?.refreshToken && value?.session) return { value, storage }
    } catch { /* Sesi yang tidak valid diabaikan. */ }
  }
  return null
}

function sessionFromUser(user) {
  if (!user?.id || !user.full_name || !['owner', 'staff'].includes(user.role) || user.is_active === false) {
    throw new Error('Profil pengguna dari server tidak valid.')
  }
  return { accountId: user.id, name: user.full_name, role: user.role === 'owner' ? OWNER : EMPLOYEE }
}

export function getAuthSession() {
  return storedAuth()?.value.session ?? null
}

export async function authorizedFetch(path, options = {}) {
  const saved = storedAuth()
  if (!saved) throw new Error('Sesi berakhir. Silakan masuk kembali.')
  const base = (api.defaults.baseURL || '').replace(/\/+$/, '')
  const url = base + path
  const send = token => fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: 'Bearer ' + token,
    },
  })
  const first = await send(saved.value.accessToken)
  if (first.status !== 401) return first
  const session = await restoreSession()
  const latest = storedAuth()
  if (!session || latest?.value.session.accountId !== saved.value.session.accountId) {
    throw new Error('Sesi berakhir. Silakan masuk kembali.')
  }
  const retry = await send(latest.value.accessToken)
  if (retry.status === 401) expireSession(latest.storage, latest.value.accessToken)
  return retry
}

export function updateSessionName(accountId, name) {
  const saved = storedAuth()
  if (saved?.value.session.accountId !== accountId) return null
  const session = { ...saved.value.session, name }
  saved.storage.setItem(key, JSON.stringify({ ...saved.value, session }))
  return session
}

export function clearAuthSession() {
  sessionStorage.removeItem(key)
  localStorage.removeItem(key)
  clearXaiCache()
}

function expireSession(storage, accessToken) {
  const latest = storedAuth()
  if (!latest || latest.storage !== storage || latest.value.accessToken !== accessToken) return
  clearAuthSession()
  window.dispatchEvent(new Event('lapak-steak:session-expired'))
}

export async function authenticatedRequest(config) {
  const saved = storedAuth()
  if (!saved) throw new Error('Sesi berakhir. Silakan masuk kembali.')
  const request = token => api.request({ ...config, headers: { ...config.headers, Authorization: 'Bearer ' + token } })
  try {
    return await request(saved.value.accessToken)
  } catch (error) {
    if (error.response?.status !== 401) throw error
    const session = await restoreSession()
    const latest = storedAuth()
    if (!session || latest?.value.session.accountId !== saved.value.session.accountId) {
      throw new Error('Sesi berakhir. Silakan masuk kembali.')
    }
    try {
      return await request(latest.value.accessToken)
    } catch (refreshError) {
      if (refreshError.response?.status === 401) expireSession(latest.storage, latest.value.accessToken)
      throw refreshError
    }
  }
}

export async function login(username, password, remember) {
  const response = await api.post('/api/v1/authentications', { username, password })
  const data = response.data?.data
  if (!data?.access_token || !data?.refresh_token) throw new Error('Respons login dari server tidak lengkap.')
  const session = sessionFromUser(data.user)
  const storage = remember ? localStorage : sessionStorage
  const otherStorage = remember ? sessionStorage : localStorage
  clearXaiCache()
  storage.setItem(key, JSON.stringify({ accessToken: data.access_token, refreshToken: data.refresh_token, session }))
  otherStorage.removeItem(key)
  return session
}

export async function restoreSession() {
  const saved = storedAuth()
  if (!saved) {
    clearXaiCache()
    return null
  }
  async function profile(token) {
    const response = await api.get('/api/v1/users/me', { headers: { Authorization: 'Bearer ' + token } })
    return sessionFromUser(response.data?.data)
  }
  let current = saved.value
  try {
    let session
    try {
      session = await profile(current.accessToken)
    } catch (error) {
      if (error.response?.status !== 401) throw error
      const refresh = async () => {
        const latest = storedAuth()
        if (!latest || latest.storage !== saved.storage || latest.value.session.accountId !== current.session.accountId) return null
        if (latest.value.refreshToken !== current.refreshToken) return latest.value
        const response = await api.put('/api/v1/authentications', { refresh_token: current.refreshToken })
        const tokens = response.data?.data
        if (!tokens?.access_token || !tokens?.refresh_token) throw new Error('Respons pembaruan sesi tidak lengkap.')
        const active = storedAuth()
        if (!active || active.storage !== saved.storage || active.value.refreshToken !== current.refreshToken) return null
        const updated = { ...current, accessToken: tokens.access_token, refreshToken: tokens.refresh_token }
        saved.storage.setItem(key, JSON.stringify(updated))
        return updated
      }
      current = navigator.locks ? await navigator.locks.request('lapak-steak-refresh', refresh) : await refresh()
      if (!current) return null
      session = await profile(current.accessToken)
    }
    const latest = storedAuth()
    if (!latest || latest.storage !== saved.storage || latest.value.session.accountId !== session.accountId) return null
    saved.storage.setItem(key, JSON.stringify({ ...latest.value, session }))
    return session
  } catch (error) {
    if (error.response?.status === 401) {
      expireSession(saved.storage, current.accessToken)
      return null
    }
    throw error
  }
}

export async function logout() {
  const saved = storedAuth()
  try {
    if (saved) await api.delete('/api/v1/authentications', { data: { refresh_token: saved.value.refreshToken } })
  } finally {
    clearAuthSession()
  }
}
