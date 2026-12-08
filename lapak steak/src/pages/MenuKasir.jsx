import { ArrowLeft, ImagePlus, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import DataTable from '../components/ui/DataTable'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import ApiStatus from '../components/ui/ApiStatus'
import MenuPhoto from '../components/ui/MenuPhoto'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import { OWNER } from '../services/access'
import { addMenuItem, drinkTemperature, listMenus, menuCategories, saveMenuRecipes, setMenuAvailability } from '../services/orderService'
import { apiError } from '../services/inventoryService'
import { menuImageTypes, uploadMenuImage } from '../services/menuImage'
import { money } from '../utils/format'

function NewMenu({ onClose, onSaved }) {
  const requestKey = useRequestKey()
  const lock = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('')
  const [selectedPhoto, setSelectedPhoto] = useState(null)
  const [preview, setPreview] = useState('')
  const photoFile = selectedPhoto?.file

  useEffect(() => {
    if (!photoFile) return
    const src = URL.createObjectURL(photoFile)
    setPreview(src)
    return () => URL.revokeObjectURL(src)
  }, [photoFile])

  function selectPhoto(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    setSelectedPhoto({ file, key: crypto.randomUUID() })
    setError('')
  }

  async function submit(event) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    setSaving(true)
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget))
    let imageUrl = selectedPhoto?.url
    try {
      if (selectedPhoto && !imageUrl) {
        imageUrl = await uploadMenuImage(selectedPhoto.file, selectedPhoto.key)
        setSelectedPhoto({ ...selectedPhoto, url: imageUrl })
      }
      await addMenuItem(values, requestKey, imageUrl)
      onSaved('Menu baru ditambahkan.')
    } catch (error) {
      setError(selectedPhoto && !imageUrl && [404, 405].includes(error.response?.status)
        ? 'Layanan upload foto belum tersedia. Hapus foto untuk menyimpan menu sekarang.' : apiError(error))
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  return <Modal title="Tambah menu" onClose={() => { if (!lock.current) onClose() }}>
    <form className="form-grid" onSubmit={submit}>
      <Input name="name" label="Nama menu" required minLength={2} maxLength={100} />
      <Input name="category" label="Kategori" required value={category} onChange={event => setCategory(event.target.value)} options={[{ id: '', name: 'Pilih kategori' }, ...menuCategories]} />
      {category === 'Minuman' && <label className="flex min-h-11 items-center gap-3 font-semibold">
        <input className="size-5 shrink-0 accent-[var(--primary)]" type="checkbox" name="temperature" />Sediakan pilihan Hot dan Ice
      </label>}
      <Input name="price" label="Harga (Rp)" type="number" min={1} max={9999999999} step={1} required />
      <div className="grid gap-2">
        <div className="actions">
          <label className="button secondary receipt-photo-option">
            <input type="file" accept={menuImageTypes} className="sr-only" onChange={selectPhoto} disabled={saving} />
            <ImagePlus size={16} aria-hidden="true" />{selectedPhoto ? 'Ganti foto' : 'Pilih foto (opsional)'}
          </label>
          {selectedPhoto && <Button variant="text" disabled={saving} onClick={() => { setSelectedPhoto(null); setPreview(''); setError('') }}>Hapus foto</Button>}
        </div>
        {selectedPhoto && <div className="actions min-w-0">
          {preview && <span className="menu-photo"><img src={preview} alt="Pratinjau foto menu" width="160" height="160" /></span>}
          <small className="min-w-0 break-all">{selectedPhoto.file.name}</small>
        </div>}
      </div>
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Batal</Button>
        <Button type="submit" loading={saving}>Simpan menu</Button>
      </div>
    </form>
  </Modal>
}

const emptyRecipe = () => ({ key: crypto.randomUUID(), ingredient_id: '', qty_per_portion: '' })

function RecipeEditor({ menu, ingredients, onClose, onSaved }) {
  const [recipes, setRecipes] = useState(() => menu.recipes.length
    ? menu.recipes.map(row => ({ ...row, key: row.ingredient_id })) : [emptyRecipe()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const choices = ingredients.value ?? []
  const ingredientLabel = item => item.name + ' (' + item.unit + ')'

  async function submit(event) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    setSaving(true)
    setError('')
    try {
      await saveMenuRecipes(menu.id, recipes)
      onSaved('Resep menu disimpan.')
    } catch (error) {
      setError(apiError(error))
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  function update(key, change) {
    setRecipes(current => current.map(row => row.key === key ? { ...row, ...change } : row))
  }

  return <Modal title={'Resep ' + menu.name} onClose={() => { if (!lock.current) onClose() }}>
    {!ingredients.value ? <ApiStatus {...ingredients} label="Memuat bahan baku…" /> : <form className="form-grid" onSubmit={submit}>
      <p>Isi jumlah bahan per porsi dalam satuan dasarnya.</p>
      {recipes.map((row, index) => {
        const used = new Set(recipes.filter(other => other.key !== row.key).map(other => other.ingredient_id))
        const options = choices.filter(item => item.id === row.ingredient_id || (item.active && !used.has(item.id)))
        const selected = choices.find(item => item.id === row.ingredient_id)
        return <fieldset key={row.key} disabled={saving} className="soft grid gap-3">
          <legend className="font-semibold">Bahan {index + 1}</legend>
          <Input label="Bahan baku" required value={row.ingredient_id}
            options={[{ id: '', name: 'Pilih bahan' }, ...options.map(item => ({ id: item.id, name: ingredientLabel(item) }))]}
            onChange={event => update(row.key, { ingredient_id: event.target.value })} />
          <Input label={'Jumlah per porsi' + (selected ? ' (' + selected.unit + ')' : '')}
            type="number" min="0.001" step="0.001" max="9999999" inputMode="decimal" required value={row.qty_per_portion}
            onChange={event => update(row.key, { qty_per_portion: event.target.value })} />
          {recipes.length > 1 && <Button variant="danger-outline" onClick={() => setRecipes(current => current.filter(item => item.key !== row.key))}>Hapus bahan</Button>}
        </fieldset>
      })}
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="actions">
        <Button variant="secondary" disabled={saving || recipes.length >= Math.min(100, choices.filter(item => item.active).length)}
          onClick={() => setRecipes(current => [...current, emptyRecipe()])}>Tambah bahan</Button>
        <Button type="submit" loading={saving}>Simpan resep</Button>
      </div>
    </form>}
  </Modal>
}

export default function MenuKasir() {
  const { session, ingredients, notify } = useDemo()
  const menus = useApiQuery(listMenus)
  const owner = session.role === OWNER
  const [adding, setAdding] = useState(false)
  const [recipe, setRecipe] = useState(null)
  const [changing, setChanging] = useState(null)
  const lock = useRef(false)

  function saved(message) {
    setAdding(false)
    setRecipe(null)
    menus.reload()
    notify(message)
  }

  async function toggle(row) {
    if (lock.current) return
    lock.current = true
    setChanging(row.id)
    try {
      await setMenuAvailability(row.id, !row.active)
      menus.reload()
      notify('Ketersediaan diperbarui.')
    } catch (error) {
      notify(apiError(error), true)
    } finally {
      lock.current = false
      setChanging(null)
    }
  }

  return <div className="subscreen"><Heading title="Atur menu pesanan">
    <div className="actions"><Link className="button secondary" to="/kasir"><ArrowLeft size={16} aria-hidden="true" />Kembali ke Kasir</Link>{owner && <Button onClick={() => setAdding(true)}>Tambah menu</Button>}</div>
  </Heading>
    {!menus.value ? <ApiStatus {...menus} label="Memuat menu…" /> : <Panel title="Ketersediaan menu"><DataTable rows={menus.value} columns={[
      ['Menu', row => <div className="flex min-w-0 items-center gap-3"><MenuPhoto url={row.imageUrl} /><span>{row.name}
        {row.options.filter(option => option.key === drinkTemperature.key).map(option => <small key={option.key}>{option.values.join(' / ')}</small>)}</span></div>],
      ['Kategori', row => row.category], ['Harga', row => money(row.price)],
      ['Status', row => <Badge tone={row.active ? 'green' : 'neutral'}>{row.active ? 'Tersedia' : 'Nonaktif'}</Badge>],
      ...(owner ? [['Resep', row => <Button variant="secondary" onClick={() => setRecipe(row)}>{row.recipes.length ? 'Atur resep' : 'Tambah resep'}</Button>]] : []),
      ['Pilihan', row => <Button variant="secondary" className="table-action-icon" loading={changing === row.id} disabled={changing !== null}
        aria-label={(row.active ? 'Nonaktifkan ' : 'Aktifkan ') + row.name} title={row.active ? 'Nonaktifkan' : 'Aktifkan'}
        onClick={() => toggle(row)}>{row.active ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}</Button>],
    ]} /></Panel>}
    {owner && adding && <NewMenu onClose={() => setAdding(false)} onSaved={saved} />}
    {owner && recipe && <RecipeEditor menu={recipe} ingredients={ingredients} onClose={() => setRecipe(null)} onSaved={saved} />}
  </div>
}
