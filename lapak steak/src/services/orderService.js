import { commit } from './demoService'
import { dateOffset } from '../data/mockInventory'
import { orderTypes } from '../data/mockOrders'

export const menuCategories = ['Makanan', 'Minuman', 'Add-ons']

export function addMenuItem(values) {
  return commit(data => {
    const name = values.name.trim()
    const price = Number(values.price)
    if (!name || name.length > 100) throw new Error('Isi nama menu, maksimal 100 karakter.')
    if (!menuCategories.includes(values.category)) throw new Error('Pilih kategori menu.')
    if (!Number.isSafeInteger(price) || price < 1) throw new Error('Harga harus berupa rupiah bulat yang lebih dari nol.')
    if (data.products.some(product => product.name.toLowerCase() === name.toLowerCase())) throw new Error('Nama menu sudah digunakan.')
    const product = { id: crypto.randomUUID(), name, category: values.category, price, photo: values.photo, active: true }
    return { ...data, products: [...data.products, product] }
  }, 'products')
}

export function saveOrder(values, lines) {
  return commit(data => {
    if (!orderTypes.includes(values.type)) throw new Error('Pilih jenis pesanan.')
    if (values.type === orderTypes[0] && !values.table.trim()) throw new Error('Nomor meja wajib diisi.')
    const items = lines.map(({ id, quantity, selections }) => {
      const product = data.products.find(row => row.id === id && row.active)
      if (!product || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Periksa kembali ketersediaan menu.')
      const options = (product.options ?? []).map(option => {
        const value = selections?.[option.key]
        if (!option.values.includes(value)) throw new Error('Pilih ' + option.name.toLowerCase() + ' untuk ' + product.name + '.')
        return { key: option.key, name: option.name, value }
      })
      return { id, name: product.name, price: product.price, quantity, options }
    })
    if (!items.length) throw new Error('Tambahkan menu terlebih dahulu.')
    const order = { ...values, table: values.type === orderTypes[0] ? values.table.trim() : '', id: 'POS-' + crypto.randomUUID().slice(0, 8).toUpperCase(), date: dateOffset(), createdAt: new Date().toISOString(), items, status: 'Tersimpan' }
    return { ...data, orders: [order, ...data.orders] }
  }, 'orders')
}

export function cancelOrder(id, reason) {
  const note = reason.trim()
  if (!note || note.length > 250) throw new Error('Isi alasan pembatalan, maksimal 250 karakter.')
  return commit((data, session) => {
    const current = data.orders.find(order => order.id === id)
    if (current?.status !== 'Tersimpan') throw new Error('Pesanan sudah dibatalkan atau tidak ditemukan.')
    const cancellation = {
      reason: note,
      at: new Date().toISOString(),
      accountId: session.accountId,
      name: session.name,
    }
    return { ...data, orders: data.orders.map(order => order.id === id ? { ...order, status: 'Dibatalkan', cancellation } : order) }
  }, 'orders')
}
