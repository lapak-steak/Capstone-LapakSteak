import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronDown, History, MessageSquare, Package, Plus, Send, ShieldAlert, ShoppingBag, Sparkles, Trash2, TrendingUp } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import Button from '../components/ui/Button'
import Confirm from '../components/ui/Confirm'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { deleteChatSession, getChatMessages, listChatSessions, streamChatMessage } from '../services/chatService'
import { dateLabel } from '../utils/format'
import { renderChatMarkdown } from '../utils/chatMarkdown'

const QUICK_PROMPTS = [
  { label: 'Pengeluaran terbesar minggu ini apa?', domain: 'Keuangan', icon: TrendingUp },
  { label: 'Apa yang perlu dibeli besok?', domain: 'Prediksi Belanja', icon: ShoppingBag },
  { label: 'Stok apa yang mulai menipis?', domain: 'Stok & FIFO', icon: Package },
  { label: 'Bagaimana cara catat bahan rusak?', domain: 'Bantuan', icon: BookOpen },
]

function citationLabel(cit) {
  if (!cit) return 'Sumber Data'
  if (cit.source === 'Guidebook') return cit.title ? `Panduan · ${cit.title}` : 'Panduan'
  if (cit.window_days) return `${cit.source} (${cit.window_days} hari)`
  if (cit.target_date) return `${cit.source} (${dateLabel(cit.target_date)})`
  return cit.source || 'Sumber Data'
}

export default function AsistenAI() {
  const { session } = useDemo()
  const accountId = session?.accountId ?? null
  const [sessions, setSessions] = useState([])
  const [activeSessionId, setActiveSessionId] = useState(null)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [statusLabel, setStatusLabel] = useState('')
  const [error, setError] = useState('')
  const [loadingSessions, setLoadingSessions] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [sessionToDelete, setSessionToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const abortRef = useRef(null)
  const historyRequest = useRef(null)
  const messagesRef = useRef(null)
  const followLatest = useRef(true)

  useEffect(() => {
    abortRef.current?.abort()
    historyRequest.current?.abort()
    setSessions([])
    setActiveSessionId(null)
    setMessages([])
    setError('')
    setHistoryError('')
    setStatusLabel('')
    setSessionToDelete(null)
    setLoadingMessages(false)
    setStreaming(false)
    if (!accountId) {
      setLoadingSessions(false)
      return undefined
    }
    const controller = new AbortController()
    setLoadingSessions(true)
    listChatSessions(controller.signal)
      .then(list => setSessions(Array.isArray(list) ? list : []))
      .catch(err => {
        if (!controller.signal.aborted) {
          setHistoryError(err?.response?.status === 429
            ? 'Terlalu banyak permintaan ke layanan AI. Coba muat ulang sebentar lagi.'
            : (err?.response?.data?.message || 'Gagal memuat riwayat percakapan.'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSessions(false)
      })
    return () => controller.abort()
  }, [accountId])

  useEffect(() => {
    const container = messagesRef.current
    if (container && messages.length && !loadingMessages && followLatest.current) {
      container.scrollTop = container.scrollHeight
    }
  }, [messages, loadingMessages])

  useEffect(() => () => {
    abortRef.current?.abort()
    historyRequest.current?.abort()
  }, [])

  async function selectSession(sessionId) {
    if (streaming || deleting) return
    historyRequest.current?.abort()
    const controller = new AbortController()
    historyRequest.current = controller
    setHistoryOpen(false)
    setError('')
    setLoadingMessages(true)
    try {
      const rows = await getChatMessages(sessionId, controller.signal)
      if (controller.signal.aborted) return
      setActiveSessionId(sessionId)
      followLatest.current = true
      setMessages(Array.isArray(rows) ? rows : [])
    } catch (err) {
      if (!controller.signal.aborted) setError(err?.response?.data?.message || 'Gagal memuat isi percakapan.')
    } finally {
      if (!controller.signal.aborted) setLoadingMessages(false)
    }
  }

  function startNewChat() {
    if (streaming) return
    historyRequest.current?.abort()
    setLoadingMessages(false)
    setActiveSessionId(null)
    setMessages([])
    setInput('')
    setHistoryOpen(false)
    setError('')
    setStatusLabel('')
  }

  async function handleDeleteSession() {
    if (!sessionToDelete || deleting) return
    const { id } = sessionToDelete
    setDeleting(true)
    setHistoryError('')
    try {
      await deleteChatSession(id)
      setSessions(prev => prev.filter(s => s.id !== id))
      if (activeSessionId === id) startNewChat()
    } catch (err) {
      setHistoryError(err?.response?.data?.message || 'Gagal menghapus percakapan.')
    } finally {
      setDeleting(false)
      setSessionToDelete(null)
    }
  }

  async function sendMessage(text) {
    const clean = text.trim()
    if (!clean || streaming || loadingMessages || deleting) return

    setError('')
    setInput('')
    setStreaming(true)
    setStatusLabel('Menghubungkan ke Asisten AI...')
    followLatest.current = true

    const tempAssistantId = `pending-${Date.now()}`
    setMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', content: clean },
      {
        id: tempAssistantId,
        role: 'assistant',
        content: '',
        citations: [],
        sources_used: [],
        guardrail_triggered: false,
        metadata: {},
        pending: true,
      },
    ])

    const controller = new AbortController()
    abortRef.current = controller
    let resolvedSessionId = activeSessionId

    try {
      await streamChatMessage({
        sessionId: activeSessionId,
        message: clean,
        signal: controller.signal,
        onEvent: ({ event, data }) => {
          if (event === 'session' && data?.session_id) {
            resolvedSessionId = data.session_id
            setActiveSessionId(data.session_id)
            setSessions(prev => {
              const exists = prev.some(s => s.id === data.session_id)
              if (exists) return prev
              return [{ id: data.session_id, title: data.title || clean, updated_at: new Date().toISOString() }, ...prev]
            })
          } else if (event === 'status' && data?.label) {
            setStatusLabel(data.label)
          } else if (event === 'token' && data?.delta) {
            setMessages(prev => prev.map(m => (
              m.id === tempAssistantId ? { ...m, content: m.content + data.delta } : m
            )))
          } else if (event === 'verification' && data) {
            setMessages(prev => prev.map(m => {
              if (m.id !== tempAssistantId) return m
              const nextContent = data.corrected_answer ? data.corrected_answer : m.content
              return {
                ...m,
                content: nextContent,
                citations: Array.isArray(data.citations) ? data.citations : [],
                sources_used: Array.isArray(data.sources_used) ? data.sources_used : [],
                guardrail_triggered: Boolean(data.guardrail_triggered),
                metadata: {
                  ...m.metadata,
                  guardrail_reason: data.guardrail_reason || null,
                  data_status: data.data_status || 'sufficient',
                  sql_audit: data.sql_audit || null,
                  corrected: Boolean(data.corrected_answer),
                },
              }
            }))
          } else if (event === 'done' && data) {
            setMessages(prev => prev.map(m => (
              m.id === tempAssistantId
                ? {
                    ...m,
                    id: data.message_id || m.id,
                    pending: false,
                    metadata: { ...m.metadata, source: data.source, latency_ms: data.latency_ms },
                  }
                : m
            )))
          }
        },
      })
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Gagal menerima jawaban dari Asisten AI.')
        setMessages(prev => prev.map(m => (
          m.id === tempAssistantId
            ? { ...m, pending: false, content: m.content || 'Terjadi gangguan saat memproses pertanyaan.' }
            : m
        )))
      }
    } finally {
      setStreaming(false)
      setStatusLabel('')
      if (resolvedSessionId) {
        listChatSessions().then(list => Array.isArray(list) && setSessions(list)).catch(() => {})
      }
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    sendMessage(input)
  }

  return <>
    <Heading
      title="Asisten AI"
      subtitle="Tanya soal stok, belanja, keuangan, atau cara pakai aplikasi."
      className="heading-compact"
    />

    <div className="chat-layout">
      <Panel className="chat-sidebar-panel">
        <div className="chat-sidebar-header">
          <h2 className="chat-history-title">Riwayat</h2>
          <Button
            variant="secondary"
            className="chat-history-toggle"
            aria-expanded={historyOpen}
            aria-controls="chat-history"
            onClick={() => setHistoryOpen(open => !open)}
          >
            <History size={16} aria-hidden="true" />
            Riwayat
            <ChevronDown size={15} aria-hidden="true" className={historyOpen ? 'rotate-180' : ''} />
          </Button>
          <Button variant="secondary" onClick={startNewChat} disabled={streaming || deleting}>
            <Plus size={16} aria-hidden="true" />
            Chat baru
          </Button>
        </div>

        <div id="chat-history" className={`chat-history-content${historyOpen ? ' is-open' : ''}`}>
          {historyError && <p className="chat-error" role="alert">{historyError}</p>}
          {loadingSessions ? <p className="chat-empty-note" role="status">Memuat riwayat…</p> : sessions.length ? (
            <ul className="chat-session-list" aria-label="Percakapan tersimpan">
              {sessions.map(session => (
                <li key={session.id} className={`chat-session-row${activeSessionId === session.id ? ' active' : ''}`}>
                  <button
                    type="button"
                    className="chat-session-item"
                    aria-current={activeSessionId === session.id || undefined}
                    onClick={() => selectSession(session.id)}
                    disabled={streaming || deleting}
                  >
                    <MessageSquare size={15} aria-hidden="true" />
                    <span>{session.title}</span>
                  </button>
                  <button
                    type="button"
                    className="chat-session-delete"
                    aria-label={`Hapus percakapan ${session.title}`}
                    onClick={() => setSessionToDelete(session)}
                    disabled={streaming || loadingMessages || deleting}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : !historyError && <p className="chat-empty-note">Belum ada percakapan tersimpan.</p>}
        </div>
      </Panel>

      <Panel className="chat-main-panel">
        <div
          ref={messagesRef}
          className={`chat-messages${messages.length && !loadingMessages ? ' chat-conversation' : ''}`}
          aria-label="Percakapan"
          aria-live={streaming ? 'off' : 'polite'}
          onScroll={event => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
            followLatest.current = scrollHeight - scrollTop - clientHeight <= 40
          }}
        >
          {loadingMessages ? <p className="chat-empty-note" role="status">Memuat percakapan…</p> : messages.length === 0 ? (
            <div className="chat-welcome">
              <h2><Sparkles size={16} aria-hidden="true" />Contoh pertanyaan</h2>
              <div className="chat-quick-grid">
                {QUICK_PROMPTS.map(item => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className="chat-quick-chip"
                      onClick={() => sendMessage(item.label)}
                      disabled={streaming}
                    >
                      <span className="chat-quick-domain">
                        <Icon size={15} aria-hidden="true" />
                        {item.domain}
                      </span>
                      <strong>{item.label}</strong>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            messages.map(msg => (
              <article key={msg.id} className={`chat-bubble chat-bubble-${msg.role}`}>
                <div className="chat-bubble-meta">
                  <strong>{msg.role === 'user' ? 'Anda' : 'Asisten AI'}</strong>
                  {msg.metadata?.source === 'statistical_fallback' && (
                    <Badge tone="neutral">Mode Cadangan</Badge>
                  )}
                </div>
                <div className="chat-bubble-text">
                  {msg.content
                    ? (msg.role === 'assistant'
                      ? renderChatMarkdown(msg.content, { streaming: Boolean(msg.pending) })
                      : msg.content)
                    : (msg.pending ? 'Menyusun jawaban...' : '')}
                </div>

                {msg.role === 'assistant' && msg.guardrail_triggered && (
                  <div className="chat-guardrail-note">
                    <ShieldAlert size={14} aria-hidden="true" />
                    <span>
                      {msg.metadata?.corrected
                        ? 'Sebagian angka disesuaikan otomatis ke data terverifikasi Lapak Steak.'
                        : msg.metadata?.guardrail_reason === 'write_not_allowed'
                          ? 'Aksi tulis data dibatasi; ubah data lewat formulir aplikasi.'
                          : msg.metadata?.guardrail_reason === 'price_manipulation_blocked'
                            ? 'Harga acuan bahan selalu mengikuti database resmi Lapak Steak.'
                            : msg.metadata?.data_status === 'empty'
                            ? 'Data untuk pertanyaan ini belum tersedia pada rentang tersebut.'
                            : 'Respons dibatasi oleh aturan keamanan dan akurasi data.'}
                    </span>
                  </div>
                )}

                {msg.role === 'assistant' && msg.metadata?.data_status === 'sparse' && (
                  <small className="chat-sparse-note">Data aktif masih terbatas (&lt; 3 hari), tren dapat berubah.</small>
                )}

                {msg.role === 'assistant' && Array.isArray(msg.citations) && msg.citations.some(cit => cit?.is_stale) && (
                  <small className="chat-sparse-note">Stok berubah sejak prediksi terakhir dihitung; gunakan stok aktual sebagai acuan.</small>
                )}

                {msg.role === 'assistant' && Array.isArray(msg.citations) && msg.citations.some(cit => cit?.has_unpriced_items) && (
                  <small className="chat-sparse-note">Sebagian bahan belum memiliki harga acuan sehingga estimasi anggaran bersifat parsial.</small>
                )}

                {msg.role === 'assistant' && Array.isArray(msg.citations) && msg.citations.length > 0 && (
                  <div className="chat-citations">
                    {msg.citations.map((cit, idx) => (
                      <Badge key={`${msg.id}-cit-${idx}`} tone="orange">
                        {citationLabel(cit)}
                      </Badge>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <div className="chat-controls">
          {error && <p className="chat-error" role="alert">{error}</p>}
          {streaming && statusLabel && <small className="chat-status" role="status">{statusLabel}</small>}

          <form className="chat-composer" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="asisten-ai-input">Pertanyaan untuk Asisten AI</label>
            <textarea
              id="asisten-ai-input"
              rows={2}
              maxLength={500}
              placeholder="Tulis pertanyaanmu…"
              value={input}
              disabled={streaming || loadingMessages || deleting}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  sendMessage(input)
                }
              }}
            />
            <Button type="submit" loading={streaming} disabled={loadingMessages || deleting || !input.trim()}>
              {!streaming && <Send size={16} aria-hidden="true" />}
              Kirim
            </Button>
          </form>
        </div>
      </Panel>
    </div>
    {sessionToDelete && <Confirm
      title="Hapus percakapan?"
      label="Hapus"
      cancelLabel="Batal"
      busy={deleting}
      onClose={() => setSessionToDelete(null)}
      onConfirm={handleDeleteSession}
    >
      Percakapan “{sessionToDelete.title}” akan dihapus dari riwayat.
    </Confirm>}
  </>
}
