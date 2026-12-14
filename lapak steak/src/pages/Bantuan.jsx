import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, KeyRound, LifeBuoy, Settings2 } from 'lucide-react'
import { Heading, Panel } from '../components/ui/Screen'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { helpTopics } from '../data/mockHelp'
import { useDemo } from '../context/DemoContext.js'
import { canOpen, OWNER } from '../services/access'
import { contains } from '../utils/format'
import WhatsAppContact from '../components/ui/WhatsAppContact'
import { navigation } from '../routes/navigation'

const helpIcons = new Map(navigation.flatMap(([, links]) => links.map(([path, , Icon]) => [path, Icon])))
helpIcons.set('/kasir/menu', Settings2)

export default function Bantuan() {
  const { session } = useDemo()
  const [search, setSearch] = useState('')
  const [selectedTopic, setSelectedTopic] = useState('')
  const [opened, setOpened] = useState(null)
  const topics = helpTopics.filter(topic => !topic.path || canOpen(session, topic.path))
  const terms = search.trim().split(/\s+/)
  const matches = topics.filter(topic => !selectedTopic || topic.title === selectedTopic)
    .map(topic => ({
      ...topic,
      guides: topic.guides.filter(guide => terms.every(term =>
        contains(term, topic.title, guide.title, guide.keywords, ...guide.steps, guide.note))),
    }))
    .filter(topic => topic.guides.length)
  const isOwner = session.role === OWNER

  return <>
    <Heading title="Bantuan" subtitle="Cari tugas atau pilih fitur untuk melihat langkahnya." />
    <Panel className="help-filters">
      <Input label="Cari panduan" type="search" placeholder="Scan struk, resep, laporan…" value={search} onChange={event => setSearch(event.target.value)} />
      <Input label="Fitur" options={[{ id: '', name: 'Semua fitur' }, ...topics.map(topic => topic.title)]}
        value={selectedTopic} onChange={event => setSelectedTopic(event.target.value)} />
    </Panel>
    {matches.length ? <div className="help-topics">
      {matches.map(topic => {
        const Icon = helpIcons.get(topic.path) ?? KeyRound
        return <Panel key={topic.title} className="help-topic">
          <header className="help-topic-heading">
            <span className="help-icon"><Icon size={18} aria-hidden="true" /></span>
            <h2>{topic.title}</h2>
          </header>
          <ul className="help-topic-list">
            {topic.guides.map(guide => <li key={guide.title}>
              <button type="button" aria-haspopup="dialog" className="help-guide" onClick={() => setOpened({ topic, guide })}>
                <span>{guide.title}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>)}
          </ul>
        </Panel>
      })}
    </div> : <Panel><p className="empty" role="status">Panduan tidak ditemukan. Coba kata kunci lain atau pilih Semua fitur.</p></Panel>}
    <Panel className="help-contact">
      <span className="help-icon"><LifeBuoy size={18} aria-hidden="true" /></span>
      <div className="help-contact-copy">
        <h2>Butuh bantuan akun?</h2>
        <p>{isOwner ? 'Hubungi administrator sistem untuk bantuan pemulihan akun.' : 'Hubungi pemilik usaha untuk bantuan akun atau akses.'}</p>
      </div>
      {!isOwner && <WhatsAppContact />}
    </Panel>
    {opened && <Modal title={opened.guide.title} onClose={() => setOpened(null)}>
      <ol className="ml-5 grid list-decimal gap-3">{opened.guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
      {opened.guide.note && <p className="notice mt-4">{opened.guide.note}</p>}
      {opened.topic.path && <Link className="button primary mt-5" to={opened.topic.path}>Buka {opened.topic.title}</Link>}
    </Modal>}
  </>
}
