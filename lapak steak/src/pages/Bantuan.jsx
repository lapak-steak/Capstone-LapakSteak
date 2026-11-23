import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { guides } from '../data/mockHelp'
import { useDemo } from '../context/DemoContext.js'
import { canOpen } from '../services/access'
import { contains } from '../utils/format'
import WhatsAppContact from '../components/ui/WhatsAppContact'

export default function Bantuan() {
  const { session } = useDemo()
  const [search, setSearch] = useState('')
  const [opened, setOpened] = useState(null)
  const matches = guides.filter(guide => canOpen(session, guide.path) && contains(search, guide.title, guide.menu, guide.description, ...guide.steps))

  return <>
    <Heading title="Bantuan" subtitle="Pilih tugas yang ingin kamu lakukan." />
    <Input type="search" aria-label="Cari panduan" placeholder="Contoh: scan struk, pesanan, atau batas simpan" value={search} onChange={event => setSearch(event.target.value)} />
    {matches.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {matches.map(guide => <Panel key={guide.title} className="flex flex-col gap-3">
        <h3 className="text-base font-bold">{guide.title}</h3>
        <p>{guide.description}</p>
        <Button className="mt-auto self-start" variant="secondary" onClick={() => setOpened(guide)} aria-label={'Baca panduan ' + guide.title}>Baca langkahnya</Button>
      </Panel>)}
    </div> : <Panel><p className="empty">Panduan tidak ditemukan.</p></Panel>}
    <Panel className="heading">
      <div><h3 className="text-base font-bold">Butuh bantuan?</h3><p>Untuk masalah akun atau akses, hubungi pemilik usaha.</p></div>
      <WhatsAppContact />
    </Panel>
    {opened && <Modal title={opened.title} onClose={() => setOpened(null)}>
      <ol className="ml-5 grid list-decimal gap-3">{opened.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <Link className="button primary mt-5" to={opened.path}>Buka {opened.menu}</Link>
    </Modal>}
  </>
}
