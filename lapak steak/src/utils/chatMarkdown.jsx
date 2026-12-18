import { Fragment } from 'react'

const INLINE_TOKEN_RE = /`([^`\n]+)`|\*\*([^\n]+?)\*\*|\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*/g

function cleanPlainChunk(text, streaming) {
  let clean = text.replace(/`/g, '')
  if (!streaming) clean = clean.replace(/\*\*/g, '')
  return clean
}

function renderInline(text, keyPrefix, streaming) {
  const nodes = []
  let lastIndex = 0
  INLINE_TOKEN_RE.lastIndex = 0
  let match

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(cleanPlainChunk(text.slice(lastIndex, match.index), streaming))
    }
    const idx = nodes.length
    if (match[1] !== undefined) {
      nodes.push(cleanPlainChunk(match[1], streaming))
    } else if (match[2] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx}`}>{match[2].replace(/`/g, '')}</strong>)
    } else if (match[3] !== undefined) {
      nodes.push(<em key={`${keyPrefix}-i-${idx}`}>{match[3].replace(/`/g, '')}</em>)
    }
    lastIndex = INLINE_TOKEN_RE.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(cleanPlainChunk(text.slice(lastIndex), streaming))
  }
  return nodes.length > 0 ? nodes : cleanPlainChunk(text, streaming)
}

export function renderChatMarkdown(content, { streaming = false } = {}) {
  const lines = String(content || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let para = []
  let list = null

  const flushPara = () => {
    if (!para.length) return
    const key = `p-${blocks.length}`
    blocks.push(
      <p key={key}>
        {para.map((line, i) => (
          <Fragment key={`${key}-${i}`}>
            {i > 0 && <br />}
            {renderInline(line, `${key}-${i}`, streaming)}
          </Fragment>
        ))}
      </p>,
    )
    para = []
  }

  const flushList = () => {
    if (!list) return
    const key = `${list.type}-${blocks.length}`
    const ListTag = list.type
    blocks.push(
      <ListTag key={key} {...(list.type === 'ol' && list.start !== 1 ? { start: list.start } : {})}>
        {list.items.map((item, i) => (
          <li key={`${key}-${i}`}>{renderInline(item, `${key}-${i}`, streaming)}</li>
        ))}
      </ListTag>,
    )
    list = null
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) {
      flushPara()
      flushList()
      continue
    }
    const ulMatch = rawLine.match(/^\s*[-*]\s+(.+)$/)
    if (ulMatch) {
      flushPara()
      if (!list || list.type !== 'ul') {
        flushList()
        list = { type: 'ul', items: [] }
      }
      list.items.push(ulMatch[1])
      continue
    }
    const olMatch = rawLine.match(/^\s*(\d+)[.)]\s+(.+)$/)
    if (olMatch) {
      flushPara()
      const startNum = Number.parseInt(olMatch[1], 10)
      if (!list || list.type !== 'ol') {
        flushList()
        list = { type: 'ol', start: Number.isFinite(startNum) ? startNum : 1, items: [] }
      }
      list.items.push(olMatch[2])
      continue
    }
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/)
    if (headingMatch) {
      flushPara()
      flushList()
      const key = `h-${blocks.length}`
      blocks.push(<p key={key}><strong>{headingMatch[1].replace(/[`*]/g, '')}</strong></p>)
      continue
    }
    flushList()
    para.push(trimmed)
  }

  flushPara()
  flushList()
  return blocks
}
