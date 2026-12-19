import { ArrowLeft, ImagePlus, Pause, Pencil, Play } from 'lucide-react'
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
import { addMenuItem, drinkTemperature, listMenus, menuCategories, menuCategory, saveMenuRecipes, setMenuAvailability, temperatureLabel, updateMenuDetails } from '../services/orderService'
import { apiError } from '../services/inventoryService'
import { menuImageTypes, uploadMenuImage } from '../services/menuImage'
import { money } from '../utils/format'

const minMenuPrice = 1

function MenuEditor({ menu, onClose, onSaved, onStatusSaved }) {
  const requestKey = useRequestKey()
  const lock = useRef(false)
  const [pendingAction, setPendingAction] = useState(null)
  const [error, setError] = useState('')
  const [name, setName] = useState(menu?.name ?? '')
  const [price, setPrice] = useState(menu?.price?.toString() ?? '')
  const [category, setCategory] = useState('')
  const [active, setActive] = useState(menu?.active)
  const [selectedPhoto, setSelectedPhoto] = useState(null)
  const [preview, setPreview] = useState('')
  const photoFile = selectedPhoto?.file
  const saving = pendingAction !== null
  const nameChanged = name.trim() !== menu?.name
  const priceChanged = price !== '' && Number(price) !== menu?.price
  const canSave = !menu || nameChanged || priceChanged || Boolean(selectedPhoto)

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
    if (lock.current || !canSave) return
    if (name.trim().length < 2) { setError('Nama menu minimal 2 karakter.'); return }
    if (!(Number(price) >= minMenuPrice)) { setError('Harga menu minimal Rp1.'); return }
    lock.current = true
    setPendingAction('save')
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget))
    let imageUrl = selectedPhoto?.url
    try {
      if (selectedPhoto && !imageUrl) {
        imageUrl = await uploadMenuImage(selectedPhoto.file, selectedPhoto.key)
        setSelectedPhoto({ ...selectedPhoto, url: imageUrl })
      }
      if (menu) await updateMenuDetails(menu.id, {
        name: nameChanged ? name.trim() : undefined,
        price: priceChanged ? Number(price) : undefined,
        imageUrl,
      })
      else await addMenuItem(values, requestKey, imageUrl)
      onSaved(menu ? 'Menu berhasil diperbarui.' : 'Menu baru ditambahkan.')
    } catch (error) {
      setError(selectedPhoto && !imageUrl && [404, 405].includes(error.response?.status)
        ? 'Layanan upload foto belum tersedia. Coba lagi nanti.' : apiError(error))
    } finally {
      lock.current = false
      setPendingAction(null)
    }
  }

  async function toggleAvailability() {
    if (!menu || lock.current) return
    lock.current = true
    setPendingAction('status')
    setError('')
    try {
      const updated = await setMenuAvailability(menu.id, !active)
      setActive(updated.is_active)
      onStatusSaved(updated.is_active ? 'Menu diaktifkan.' : 'Menu dinonaktifkan.')
    } catch (error) {
      setError(apiError(error))
    } finally {
      lock.current = false
      setPendingAction(null)
    }
  }

  return <Modal title={menu ? 'Edit menu' : 'Tambah menu'} onClose={() => { if (!lock.current) onClose() }}>
    <form className="form-grid" onSubmit={submit}>
      <Input name="name" label="Nama menu" required minLength={2} maxLength={100} value={name} disabled={saving}
        onChange={event => { setName(event.target.value); setError('') }} />
      {!menu && <>
        <Input name="category" label="Kategori" required value={category} onChange={event => setCategory(event.target.value)} options={[{ id: '', name: 'Pilih kategori' }, ...menuCategories]} />
        {category === 'Minuman' && <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input className="size-5 shrink-0 accent-[var(--primary)]" type="checkbox" name="temperature" />Sediakan pilihan Panas dan Dingin
        </label>}
      </>}
      <Input name="price" label="Harga (Rp)" type="number" inputMode={menu ? 'decimal' : 'numeric'} min={minMenuPrice}
        max={9999999999} step={menu ? 0.01 : 1} required value={price} disabled={saving}
        onChange={event => { setPrice(event.target.value); setError('') }} />
      {menu && <div className="grid gap-3">
        <div className="flex items-center gap-3"><MenuPhoto url={menu.imageUrl} /><span>Foto saat ini</span></div>
        <div className="actions" aria-label="Ketersediaan menu" role="group">
          <Badge tone={active ? 'green' : 'neutral'}>{active ? 'Tersedia' : 'Nonaktif'}</Badge>
          <Button variant={active ? 'danger-outline' : 'secondary'} loading={pendingAction === 'status'} disabled={saving} onClick={toggleAvailability}>
            {active ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {active ? 'Nonaktifkan menu' : 'Aktifkan menu'}
          </Button>
        </div>
      </div>}
      <div className="grid gap-2">
        <div className="actions">
          <label className="button secondary receipt-photo-option">
            <input type="file" accept={menuImageTypes} className="sr-only" onChange={selectPhoto} disabled={saving} />
            <ImagePlus size={16} aria-hidden="true" />{selectedPhoto ? 'Ganti foto pilihan' : menu ? 'Pilih foto' : 'Pilih foto (opsional)'}
          </label>
          {selectedPhoto && <Button variant="text" disabled={saving} onClick={() => { setSelectedPhoto(null); setPreview(''); setError('') }}>Hapus pilihan</Button>}
        </div>
        {selectedPhoto && <div className="actions min-w-0">
          {preview && <span className="menu-photo"><img src={preview} alt="Pratinjau foto menu" width="160" height="160" /></span>}
          <small className="min-w-0 break-all">{selectedPhoto.file.name}</small>
        </div>}
      </div>
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Batal</Button>
        <Button type="submit" loading={pendingAction === 'save'} disabled={saving || !canSave}>{menu ? 'Simpan perubahan' : 'Simpan menu'}</Button>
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
  const { ingredients, notify } = useDemo()
  const menus = useApiQuery(listMenus)
  const [editor, setEditor] = useState(null)
  const [recipe, setRecipe] = useState(null)
  function refreshMenus(message) {
    menus.reload()
    notify(message)
  }

  function saved(message) {
    setEditor(null)
    setRecipe(null)
    refreshMenus(message)
  }

  return <div className="subscreen"><Heading title="Atur menu pesanan">
    <div className="actions"><Link className="button secondary" to="/kasir"><ArrowLeft size={16} aria-hidden="true" />Kembali ke Kasir</Link><Button onClick={() => setEditor({})}>Tambah menu</Button></div>
  </Heading>
    {!menus.value ? <ApiStatus {...menus} label="Memuat menu…" /> : <Panel><DataTable title="Ketersediaan menu" rows={menus.value} columns={[
      ['Menu', row => <div className="flex min-w-0 items-center gap-3"><MenuPhoto url={row.imageUrl} /><span><span className="product-name">{row.name}</span>
        {row.options?.filter(option => option.key === drinkTemperature.key).map(option => <small key={option.key}>{option.values.map(temperatureLabel).join(' / ')}</small>)}</span></div>],
      ['Kategori', menuCategory], ['Harga', row => money(row.price)],
      ['Status', row => <Badge tone={row.active ? 'green' : 'neutral'}>{row.active ? 'Tersedia' : 'Nonaktif'}</Badge>],
      ['Resep', row => <Button variant="secondary" onClick={() => setRecipe(row)}>{row.recipes.length ? 'Atur resep' : 'Tambah resep'}</Button>],
      ['Pilihan', row => <Button variant="secondary" onClick={() => setEditor({ menu: row })}><Pencil size={16} aria-hidden="true" />Edit<span className="sr-only"> {row.name}</span></Button>],
    ]} /></Panel>}
    {editor && <MenuEditor {...editor} onClose={() => setEditor(null)} onSaved={saved} onStatusSaved={refreshMenus} />}
    {recipe && <RecipeEditor menu={recipe} ingredients={ingredients} onClose={() => setRecipe(null)} onSaved={saved} />}
  </div>
}
