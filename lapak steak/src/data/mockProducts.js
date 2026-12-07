const steakOptions = [
  { key: 'sauce', name: 'Saus', values: ['Blackpepper', 'BBQ Original', 'BBQ Pedas'] },
  { key: 'carb', name: 'Karbo', values: ['Nasi Putih Pulen', 'Kentang Goreng Renyah'] },
]

export const drinkTemperature = { key: 'temperature', name: 'Suhu', values: ['Panas', 'Es'] }

export const products = [
  { id: 'chicken-single', name: 'Chicken Steak Single', category: 'Makanan', price: 18000, options: steakOptions, photo: '/menu/chicken-single.png' },
  { id: 'chicken-double', name: 'Chicken Steak Double', category: 'Makanan', price: 25000, options: steakOptions },
  { id: 'iced-tea', name: 'Teh', category: 'Minuman', price: 5000, options: [drinkTemperature] },
  { id: 'mineral-water', name: 'Air Mineral', category: 'Minuman', price: 4000 },
  { id: 'melted-cheese', name: 'Keju Leleh', category: 'Add-ons', price: 5000 },
  { id: 'egg', name: 'Telur', category: 'Add-ons', price: 4000 },
  { id: 'extra-sauce', name: 'Saus Extra', category: 'Add-ons', price: 3000 },
].map(product => ({ ...product, active: true, photo: product.photo ?? '/menu/' + product.id + '.jpg' }))
