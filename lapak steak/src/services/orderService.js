import { createRecord, listPage, request } from './apiData'

import { invalidateXaiCache } from './xaiCache'
import { normalizeMenuCategory } from '../utils/predictionDisplay'

const menusPath = '/api/v1/menus'
const transactionsPath = '/api/v1/cashier/transactions'
const serviceTypes = { 'Makan di tempat': 'dine_in', Bungkus: 'takeaway' }
const serviceNames = { dine_in: 'Makan di tempat', takeaway: 'Bungkus' }

export const menuCategories = ['Makanan', 'Minuman', 'Tambahan']
export const orderTypes = Object.keys(serviceTypes)
export const drinkTemperature = { key: 'temperature', name: 'Penyajian', values: ['Hot', 'Ice'] }
export const temperatureLabel = value => ({
  hot: 'Panas', ice: 'Dingin', es: 'Dingin', normal: 'Tanpa Es', 'room temp': 'Tanpa Es',
})[value.toLowerCase()] ?? value
export const menuCategory = row => normalizeMenuCategory(row?.category)

function mapMenu(row) {
  return {
    id: row.id, name: row.name, category: row.category ?? null, price: Number(row.price),
    active: row.is_active, imageUrl: row.image_url, options: row.options ?? null, recipes: row.recipes ?? [],
  }
}

export async function listMenus(signal) {
  const groups = await Promise.all([true, false].map(is_active => request(menusPath, { params: { is_active }, signal })))
  return [...new Map(groups.flat().map(row => [row.id, mapMenu(row)])).values()]
    .sort((a, b) => menuCategory(a).localeCompare(menuCategory(b), 'id') || a.name.localeCompare(b.name, 'id'))
}

export function addMenuItem(values, requestKey, imageUrl) {
  const options = values.category === 'Minuman' && values.temperature === 'on' ? [drinkTemperature] : null
  return createRecord(menusPath, {
    name: values.name.trim(), category: values.category, price: Number(values.price), options, image_url: imageUrl ?? null,
  }, requestKey)
}

export function setMenuAvailability(id, active) {
  return request(menusPath + '/' + encodeURIComponent(id) + '/availability', { method: 'patch', data: { is_active: active } })
}

export async function updateMenuDetails(id, { name, price, imageUrl }) {
  const menu = (await listMenus()).find(row => row.id === id)
  if (!menu) throw new Error('Menu tidak ditemukan. Muat ulang daftar menu.')
  return request(menusPath + '/' + encodeURIComponent(id), {
    method: 'put',
    data: { name: name ?? menu.name, category: menu.category, price: price ?? menu.price, options: menu.options, image_url: imageUrl ?? menu.imageUrl ?? null },
  })
}

export function saveMenuRecipes(id, recipes) {
  return request(menusPath + '/' + encodeURIComponent(id) + '/recipes', {
    method: 'put',
    data: { recipes: recipes.map(row => ({ ingredient_id: row.ingredient_id, qty_per_portion: Number(row.qty_per_portion) })) },
  })
}

export async function listOrders(page, limit, signal) {
  const data = await listPage(transactionsPath, { page, limit }, signal)
  return { ...data, rows: data.rows.map(row => ({
    id: row.id, type: serviceNames[row.service_type], name: row.customer_name, note: row.notes,
    createdAt: row.created_at, recordedBy: row.created_by_name, receivedAt: row.received_at, receivedBy: row.received_by,
    total: Number(row.total_amount),
    items: row.items.map(item => ({
      name: item.menu_name, quantity: item.portions, options: Object.entries(item.selected_options ?? {}),
    })),
  })) }
}

export async function saveOrder(values, lines, requestKey) {
  if (!Object.hasOwn(serviceTypes, values.type)) throw new Error('Pilih jenis pesanan.')
  const saved = await createRecord(transactionsPath, {
    service_type: serviceTypes[values.type], customer_name: values.name.trim() || null, notes: values.note.trim() || null,
    items: lines.map(line => ({
      menu_id: line.id, portions: line.quantity,
      selected_options: Object.keys(line.selections).length ? line.selections : null,
    })),
  }, requestKey)
  invalidateXaiCache('finance', 'shopping')
  return saved
}
