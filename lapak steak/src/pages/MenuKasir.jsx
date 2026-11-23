import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import DataTable from '../components/ui/DataTable'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { saveRecord } from '../services/demoService'
import { addMenuItem, menuCategories } from '../services/orderService'
import { money } from '../utils/format'

export default function MenuKasir() {
  const { data, run } = useDemo()
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (saving) return
    const { photo: file, ...values } = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setSaving(true)
    try {
      let photo
      if (file?.size) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 512 * 1024) {
          throw new Error('Foto harus berupa JPG, PNG, atau WebP dengan ukuran maksimal 512 KB.')
        }
        photo = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () => reject(new Error('Foto menu tidak dapat dibaca.'))
          reader.readAsDataURL(file)
        })
      }
      if (run(() => {
        try {
          return addMenuItem({ ...values, photo })
        } catch (error) {
          setError(error.message)
          throw error
        }
      }, 'Menu baru ditambahkan.')) setAdding(false)
    } catch (error) {
      setError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return <div className="subscreen"><Heading title="Atur menu pesanan">
    <div className="actions"><Link className="button secondary" to="/kasir">Kembali ke Kasir</Link><Button onClick={() => { setError(''); setAdding(true) }}>Tambah menu</Button></div>
  </Heading>
    <Panel title="Ketersediaan menu"><DataTable rows={data.products} columns={[
      ['Menu', row => row.name], ['Kategori', row => row.category], ['Harga', row => money(row.price)],
      ['Status', row => <Badge tone={row.active ? 'green' : 'neutral'}>{row.active ? 'Tersedia' : 'Nonaktif'}</Badge>],
      ['Pilihan', row => <Button variant="text" onClick={() => run(() => saveRecord('products', { ...row, active: !row.active }), 'Ketersediaan diperbarui.')}>{row.active ? 'Nonaktifkan' : 'Aktifkan'}</Button>],
    ]} /></Panel>
    {adding && <Modal title="Tambah menu" onClose={() => setAdding(false)}>
      <form className="form-grid" onSubmit={submit}>
        <Input name="name" label="Nama menu" required maxLength={100} />
        <Input name="category" label="Kategori" required options={[{ id: '', name: 'Pilih kategori' }, ...menuCategories]} />
        <Input name="price" label="Harga (Rp)" type="number" min={1} step={1} required />
        <Input name="photo" label="Foto menu (opsional, maks. 512 KB)" type="file" accept="image/jpeg,image/png,image/webp" />
        {error && <p className="danger" role="alert">{error}</p>}
        <div className="actions">
          <Button variant="secondary" onClick={() => setAdding(false)}>Batal</Button>
          <Button type="submit" loading={saving}>Simpan menu</Button>
        </div>
      </form>
    </Modal>}
  </div>
}
