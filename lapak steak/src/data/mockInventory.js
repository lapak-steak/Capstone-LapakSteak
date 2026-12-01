export const inventory = [
  ['Daging Tenderloin Aus Meltique', 'Daging sapi', 'kg', 4.2, 15, 185000, 'MeatPro Bandung'],
  ['Sirloin Steak Cut 200gr', 'Daging sapi', 'pack', 38, 20, 34500, 'MeatPro Bandung'],
  ['Dada Ayam Fillet Boneless', 'Ayam', 'kg', 26.5, 10, 48000, 'Dapur Pusat'],
  ['Saus Blackpepper Premix', 'Saus', 'liter', 7, 10, 62000, 'Dapur Pusat'],
  ['French Fries Straight Cut 2.5kg', 'Pelengkap', 'bag', 2, 8, 78500, 'Toko Sumber Mas'],
  ['Minyak Goreng Sawit 18L', 'Pelengkap', 'jerigen', 14, 5, 265000, 'Toko Sumber Mas'],
  ['Kentang Kupas', 'Pelengkap', 'kg', 22, 8, 28000, 'Toko Sumber Mas'],
  ['Saus Barbeque Signature', 'Saus', 'kg', 11, 4, 62500, 'Dapur Pusat'],
  ['Buncis Segar', 'Sayuran', 'kg', 0, 2, 18000, 'Pasar lokal'],
  ['Wortel Segar', 'Sayuran', 'kg', 0, 2, 15000, 'Pasar lokal'],
  ['Tomat Segar', 'Sayuran', 'kg', 0, 2, 17000, 'Pasar lokal'],
].map(([name, category, unit, stock, minimum, price, supplier], index) => ({ id: String(index + 1), name, category, unit, stock, minimum, price, supplier, location: index < 3 ? 'Freezer' : 'Gudang', active: true }))

export const stockTypes = [['masuk', 'Bahan masuk (restock)'], ['pakai', 'Pemakaian dapur'], ['buang', 'Bahan terbuang (waste)']]
export const dateOffset = (days = 0) => {
  const date = new Date(Date.now() + days * 86400000)
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const { year, month, day } = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return [year, month, day].join('-')
}
export const openingBatches = inventory.filter(item => item.stock > 0).flatMap(item => {
  if (item.id === '7') return [
    { id: 'kentang-awal-1', itemId: item.id, remaining: 6, receivedOn: dateOffset(-4), useBy: dateOffset(1) },
    { id: 'kentang-awal-2', itemId: item.id, remaining: 16, receivedOn: dateOffset(-1), useBy: dateOffset(4) },
  ]
  return [{ id: 'awal-' + item.id, itemId: item.id, remaining: item.stock, receivedOn: '', useBy: '' }]
})
export const moves = [17.8, 20.9, 18.6, 24.9, 22.6, 31.4, 32.8].map((quantity, index) => ({ id: 'seed-' + index, itemId: '1', name: inventory[0].name, unit: 'kg', type: 'pakai', quantity, date: dateOffset(index - 6), note: 'Shift dapur' })).concat([
  { id: 'seed-7', itemId: '2', name: inventory[1].name, unit: 'pack', type: 'masuk', quantity: 10, date: dateOffset(-1), note: 'MeatPro Bandung' },
  { id: 'seed-8', itemId: '3', name: inventory[2].name, unit: 'kg', type: 'buang', quantity: 1.2, date: dateOffset(), note: 'Trimming' },
  ...[[2, 51.5], [6, 34.3], [7, 14.3]].map(([index, quantity]) => ({ id: 'seed-usage-' + index, itemId: inventory[index].id, name: inventory[index].name, unit: 'kg', type: 'pakai', quantity, date: dateOffset(-2), note: 'Rekap pemakaian dapur' })),
])
export const shoppingBudget = 4250000
export const plans = [[1, '1', 20], [2, '2', 15], [3, '4', 10], [4, '5', 10], [5, '8', 2]]
  .map(([id, itemId, quantity]) => ({ id: String(id), itemId, quantity, note: '', date: dateOffset() }))
export const expenses = [
  { id: '1', name: 'Pembelian bahan baku', category: 'Bahan baku', amount: 525000, date: dateOffset(-1), note: 'Restock outlet' },
  { id: '2', name: 'Gas dapur', category: 'Operasional', amount: 150000, date: dateOffset(), note: '' },
]
