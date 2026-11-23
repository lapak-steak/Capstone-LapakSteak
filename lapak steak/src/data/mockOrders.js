import { dateOffset } from './mockInventory'
export const orderTypes = ['Makan di tempat', 'Bungkus']
export const diningTables = ['01', '02', '03', '04', '05', '06', '07', '08']
export const orders = [{
  id: 'POS-142', name: 'Andi', type: 'Makan di tempat', table: '03', date: dateOffset(), status: 'Tersimpan', note: '',
  items: [{
    id: 'chicken-single', name: 'Chicken Steak Single', price: 18000, quantity: 2,
    options: [{ key: 'sauce', name: 'Saus', value: 'Blackpepper' }, { key: 'carb', name: 'Karbo', value: 'Nasi Putih Pulen' }],
  }],
}]
