import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, MessageSquare, Package, Plus, Send, ShieldAlert, ShoppingBag, Trash2, TrendingUp } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import Button from '../components/ui/Button'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { deleteChatSession, getChatMessages, listChatSessions, streamChatMessage } from '../services/chatService'
import { dateLabel } from '../utils/format'
import { renderChatMarkdown } from '../utils/chatMarkdown'

const QUICK_PROMPTS = [
  { label: 'Kenapa kas minggu ini turun?', domain: 'Keuangan', icon: TrendingUp },
  { label: 'Pengeluaran terbesar 14 hari terakhir?', domain: 'Keuangan', icon: TrendingUp },
  { label: 'Apa yang harus dibeli besok & total harganya?', domain: 'Prediksi', icon: ShoppingBag },
  { label: 'Bahan mana yang paling mahal di rencana belanja?', domain: 'Prediksi', icon: ShoppingBag },
  { label: 'Stok apa yang menipis atau hampir expired?', domain: 'Stok & FIFO', icon: Package },
  { label: 'Bahan apa yang paling banyak waste minggu ini?', domain: 'Stok & FIFO', icon: Package },
  { label: 'Cara baca status batch di Monitoring FIFO?', domain: 'Guidebook', icon: BookOpen },
]

function citationLabel(cit) {
  if (!cit) return 'Sumber Data'
  if (cit.source === 'Guidebook' && cit.title) return `Guidebook: ${cit.title}`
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
  const abortRef = useRef(null)
  const bottomRef = useRef(null)

  useEffect(() => {
    abortRef.current?.abort()
    setSessions([])
    setActiveSessionId(null)
    setMessages([])
    setError('')
    setStatusLabel('')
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
        if (err?.name !== 'CanceledError' && err?.name !== 'AbortError') {
          setError(err?.response?.status === 429
            ? 'Terlalu banyak permintaan ke layanan AI. Coba muat ulang sebentar lagi.'
            : (err?.message || 'Gagal memuat riwayat percakapan.'))
        }
      })
      .finally(() => setLoadingSessions(false))
    return () => controller.abort()
  }, [accountId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, streaming])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function selectSession(sessionId) {
    if (!sessionId || streaming) return
    setError('')
    setActiveSessionId(sessionId)
    try {
      const rows = await getChatMessages(sessionId)
      setMessages(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setError(err?.message || 'Gagal memuat isi percakapan.')
    }
  }

  function startNewChat() {
    if (streaming) return
    setActiveSessionId(null)
    setMessages([])
    setError('')
    setStatusLabel('')
  }

  async function handleDeleteSession(event, sessionId) {
    event.stopPropagation()
    if (streaming) return
    try {
      await deleteChatSession(sessionId)
      setSessions(prev => prev.filter(s => s.id !== sessionId))
      if (activeSessionId === sessionId) startNewChat()
    } catch (err) {
      setError(err?.message || 'Gagal menghapus sesi chat.')
    }
  }

  async function sendMessage(text) {
    const clean = text.trim()
    if (!clean || streaming) return

    setError('')
    setInput('')
    setStreaming(true)
    setStatusLabel('Menghubungkan ke Asisten AI...')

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
      subtitle="Tanya kondisi keuangan, stok & FIFO, prediksi belanja, dan panduan fitur Lapak Steak"
    >
      <div className="actions">
        <Link className="button secondary" to="/keuangan">Keuangan</Link>
        <Link className="button secondary" to="/rencana-belanja">Prediksi Belanja</Link>
      </div>
    </Heading>

    <div className="chat-layout">
      <Panel className="chat-sidebar-panel">
        <div className="chat-sidebar-header">
          <h2>Riwayat Chat</h2>
          <Button type="button" variant="secondary" onClick={startNewChat} disabled={streaming}>
            <Plus size={16} />
            Chat Baru
          </Button>
        </div>

        {loadingSessions ? <p className="muted">Memuat riwayat...</p> : sessions.length === 0 ? (
          <p className="chat-empty-note">Belum ada percakapan tersimpan. Mulai dengan memilih topik atau mengetik pertanyaan.</p>
        ) : (
          <ul className="chat-session-list">
            {sessions.map(session => (
              <li key={session.id}>
                <button
                  type="button"
                  className={`chat-session-item ${activeSessionId === session.id ? 'active' : ''}`}
                  onClick={() => selectSession(session.id)}
                  disabled={streaming}
                >
                  <MessageSquare size={15} />
                  <span>{session.title}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Hapus ${session.title}`}
                    className="chat-session-delete"
                    onClick={e => handleDeleteSession(e, session.id)}
                    onKeyDown={e => { if (e.key === 'Enter') handleDeleteSession(e, session.id) }}
                  >
                    <Trash2 size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="chat-main-panel">
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 ? (
            <div className="chat-welcome">
              <h3>Konsultasi Bisnis Lapak Steak</h3>
              <p>Pilih pertanyaan cepat di bawah atau ketik pertanyaan bebas Anda (maksimal 500 karakter).</p>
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
                        <Icon size={14} />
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
                    <ShieldAlert size={14} />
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
          <div ref={bottomRef} />
        </div>

        {error && <p className="danger" role="alert">{error}</p>}
        {streaming && statusLabel && <small className="chat-status">{statusLabel}</small>}

        <form className="chat-composer" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="asisten-ai-input">Pertanyaan untuk Asisten AI</label>
          <textarea
            id="asisten-ai-input"
            rows={2}
            maxLength={500}
            placeholder="Contoh: Kenapa kas minggu ini turun? atau Cara baca status FIFO..."
            value={input}
            disabled={streaming}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                sendMessage(input)
              }
            }}
          />
          <Button type="submit" disabled={streaming || !input.trim()}>
            <Send size={16} />
            {streaming ? 'Memproses...' : 'Kirim'}
          </Button>
        </form>
      </Panel>
    </div>
  </>
}
