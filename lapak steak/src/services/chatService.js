import { request } from './apiData'
import { authorizedFetch } from './authService'

export function listChatSessions(signal) {
  return request('/api/v1/ai/chat/sessions', { signal })
}

export function getChatMessages(sessionId, signal) {
  return request(`/api/v1/ai/chat/sessions/${encodeURIComponent(sessionId)}/messages`, { signal })
}

export function deleteChatSession(sessionId) {
  return request(`/api/v1/ai/chat/sessions/${encodeURIComponent(sessionId)}`, { method: 'delete' })
}

function parseSseChunk(block) {
  let eventName = 'message'
  const lines = []
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) eventName = line.slice(6).trim()
    else if (line.startsWith('data:')) lines.push(line.slice(5).trim())
  }
  if (!lines.length) return null
  try {
    return { event: eventName, data: JSON.parse(lines.join('\n')) }
  } catch {
    return { event: eventName, data: { raw: lines.join('\n') } }
  }
}

export async function streamChatMessage({ sessionId = null, message, targetDate, signal, onEvent }) {
  const response = await authorizedFetch('/api/v1/ai/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      session_id: sessionId || null,
      message,
      ...(targetDate ? { target_date: targetDate } : {}),
    }),
    signal,
  })

  if (!response.ok) {
    let errMsg = `Gagal menghubungi Asisten AI (${response.status}).`
    try {
      const body = await response.json()
      if (body?.message) errMsg = body.message
    } catch { /* ignore non-JSON error body */ }
    throw new Error(errMsg)
  }

  if (!response.body) {
    throw new Error('Browser tidak mendukung streaming SSE untuk respons chat.')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() || ''
      for (const block of blocks) {
        const parsed = parseSseChunk(block)
        if (parsed && onEvent) onEvent(parsed)
      }
    }
    if (buffer.trim()) {
      const parsed = parseSseChunk(buffer)
      if (parsed && onEvent) onEvent(parsed)
    }
  } finally {
    reader.releaseLock()
  }
}
