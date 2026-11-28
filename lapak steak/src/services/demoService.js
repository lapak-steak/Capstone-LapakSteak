import { inventory, moves, plans, expenses, openingBatches } from '../data/mockInventory'
import { products } from '../data/mockProducts'
import { orders, diningTables } from '../data/mockOrders'
import { users, demoPassword } from '../data/mockUsers'
import { OWNER, EMPLOYEE } from './access'
import { readStorage, writeStorage } from './storage'

const initial = { inventory, moves, plans, expenses, incomes: [], products, orders, users, openingBatches, batches: openingBatches, tables: diningTables.map(id => ({ id, name: 'Meja ' + id })) }
export function getData() {
  const saved = readStorage('data', initial)
  const migratedInventory = saved.openingBatches ? saved.inventory : [...saved.inventory, ...inventory.filter(row => ['9', '10', '11'].includes(row.id) && !saved.inventory.some(item => item.id === row.id || item.name.toLowerCase() === row.name.toLowerCase()))]
  const opening = saved.openingBatches ?? migratedInventory.filter(item => item.stock > 0).map(item => ({ id: 'awal-' + item.id, itemId: item.id, remaining: item.stock, receivedOn: '', useBy: '' }))
  return {
    ...initial, ...saved,
    inventory: migratedInventory,
    openingBatches: opening,
    batches: saved.batches ?? opening,
    users: saved.users.map(user => ({ ...user, role: user.role === OWNER ? OWNER : EMPLOYEE })),
    products: [
      ...products.map(product => ({
        ...product,
        active: saved.products?.find(row => row.id === product.id)?.active ?? product.active,
      })),
      ...(saved.products ?? []).filter(row => !products.some(product => product.id === row.id)),
    ],
  }
}
export function getSession() {
  const saved = readStorage('session', null) ?? readStorage('session', null, sessionStorage)
  if (!saved?.accountId) return null
  const account = getData().users.find(row => row.id === saved.accountId && row.active)
  return account ? { accountId: account.id, name: account.name, role: account.role } : null
}
export const login = (username, password, remember) => {
  const account = getData().users.find(row => row.username === username.toLowerCase())
  if (!account?.active || password !== demoPassword) throw new Error('Nama pengguna atau kata sandi demo tidak valid.')
  writeStorage('session', null, remember ? sessionStorage : localStorage)
  writeStorage('session', { accountId: account.id }, remember ? localStorage : sessionStorage)
  return getSession()
}
export const logout = () => {
  writeStorage('session', null, sessionStorage)
  return writeStorage('session', null)
}

export function commit(transform, collection) {
  const session = getSession()
  const cashierAction = collection === 'orders' || collection === 'menu-availability' || collection === 'tables'
  if (session?.role !== OWNER && !(session?.role === EMPLOYEE && cashierAction)) throw new Error('Akses ditolak untuk tindakan ini.')
  return writeStorage('data', transform(getData(), session))
}

export function saveRecord(collection, values, id = values.id ?? crypto.randomUUID()) {
  return commit(data => {
    const records = data[collection]
    const record = { ...values, id }
    const existing = records.find(item => item.id === id)
    if (collection === 'inventory' && existing && record.unit !== existing.unit && (data.openingBatches.some(batch => batch.itemId === id) || data.moves.some(move => move.itemId === id))) {
      throw new Error('Satuan bahan dengan riwayat stok tidak dapat diubah.')
    }
    if (collection === 'inventory' && existing) record.stock = existing.stock
    const next = existing ? records.map(item => item.id === id ? record : item) : [record, ...records]
    if (collection === 'users' && !next.some(user => user.active && user.role === OWNER)) throw new Error('Minimal satu akun pemilik harus tetap aktif.')
    if (collection === 'inventory' && !existing && record.stock > 0) {
      const opening = { id: 'awal-' + id, itemId: id, remaining: record.stock, receivedOn: '', useBy: '' }
      return { ...data, inventory: next, openingBatches: [...data.openingBatches, opening], batches: [...data.batches, opening] }
    }
    return { ...data, [collection]: next }
  }, collection)
}

export function removeRecord(collection, id) {
  return commit(data => ({ ...data, [collection]: data[collection].filter(item => item.id !== id) }), collection)
}
