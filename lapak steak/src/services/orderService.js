import { commit } from './demoService'
import { dateOffset } from '../data/mockInventory'
import { orderTypes } from '../data/mockOrders'

export const menuCategories = ['Makanan', 'Minuman', 'Add-ons']

export function setMenuAvailability(id, active) {
  return commit(data => {
    if (typeof active !== 'boolean') throw new Error('Status menu tidak valid.')
    if (!data.products.some(product => product.id === id)) throw new Error('Menu tidak ditemukan.')
    return {
      ...data,
      products: data.products.map(product => product.id === id ? { ...product, active } : product),
    }
  }, 'menu-availability')
}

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

export function occupiesTable(order) {
  return order.type === orderTypes[0] && order.status === 'Tersimpan' &&
    Boolean(order.table) && !order.tableReleasedAt &&
    (order.tableReleasedAt === null || order.date === dateOffset())
}

export function orderTableId(order) {
  return order.tableId ?? String(order.table || '').trim().padStart(2, '0')
}

export function saveTable(name, id) {
  return commit(data => {
    const label = name.trim()
    if (!label || label.length > 40) throw new Error('Isi nama meja, maksimal 40 karakter.')
    if (data.tables.some(table => table.id !== id && table.name.toLocaleLowerCase() === label.toLocaleLowerCase())) throw new Error('Nama meja sudah digunakan.')
    if (id && !data.tables.some(table => table.id === id)) throw new Error('Meja tidak ditemukan.')
    const tables = id ? data.tables.map(table => table.id === id ? { ...table, name: label } : table) : [...data.tables, { id: crypto.randomUUID(), name: label }]
    return { ...data, tables }
  }, 'tables')
}

export function removeTable(id) {
  return commit(data => {
    if (!data.tables.some(table => table.id === id)) throw new Error('Meja tidak ditemukan.')
    if (data.orders.some(order => occupiesTable(order) && orderTableId(order) === id)) throw new Error('Kosongkan meja sebelum menghapusnya.')
    return { ...data, tables: data.tables.filter(table => table.id !== id) }
  }, 'tables')
}

export function releaseTable(id) {
  return commit(data => {
    const order = data.orders.find(row => row.id === id)
    if (!order || !occupiesTable(order)) throw new Error('Meja sudah kosong.')
    const tableReleasedAt = new Date().toISOString()
    return { ...data, orders: data.orders.map(row => row.id === id ? { ...row, tableReleasedAt } : row) }
  }, 'orders')
}

export function confirmOrderReceived(id) {
  return commit((data, session) => {
    const order = data.orders.find(row => row.id === id)
    if (!order || order.status !== 'Tersimpan' || order.receivedAt) throw new Error('Pesanan tidak dapat ditandai diterima.')
    const receivedAt = new Date().toISOString()
    return { ...data, orders: data.orders.map(row => row.id === id ? { ...row, receivedAt, receivedBy: session.name } : row) }
  }, 'orders')
}

export function saveOrder(values, lines) {
  return commit(data => {
    if (!orderTypes.includes(values.type)) throw new Error('Pilih jenis pesanan.')
    const dineIn = values.type === orderTypes[0]
    const table = data.tables.find(row => row.id === values.table)
    if (dineIn && !table) throw new Error('Pilih meja yang tersedia.')
    if (dineIn && data.orders.some(order => occupiesTable(order) && orderTableId(order) === table.id)) {
      throw new Error('Meja sedang terisi. Pilih meja kosong.')
    }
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
    const order = { ...values, table: dineIn ? table.name : '', ...(dineIn && { tableId: table.id, tableReleasedAt: null }), id: 'POS-' + crypto.randomUUID().slice(0, 8).toUpperCase(), date: dateOffset(), createdAt: new Date().toISOString(), items, status: 'Tersimpan' }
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
