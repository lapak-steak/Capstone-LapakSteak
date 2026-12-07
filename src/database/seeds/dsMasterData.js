const STEAK_CARB_OPTIONS = [
  { key: 'carb', name: 'Karbo', values: ['Kentang Goreng Renyah', 'Nasi Putih Pulen'] },
];

const DRINK_ICE_OPTIONS = [
  { key: 'temperature', name: 'Penyajian', values: ['Dingin', 'Normal'] },
];

const SUPPLIER_BY_CATEGORY = {
  Protein: 'Pemasok Ayam & Daging Mataram',
  Sayur: 'Pasar Mandalika',
  'Sayur/Umbi': 'Pasar Mandalika',
  'Sayur/Bumbu': 'Pasar Mandalika',
  Buah: 'Pasar Mandalika',
  Rempah: 'Pasar Mandalika',
  Saus: 'Dapur Pusat Lapak Steak',
  Minuman: 'Distributor Minuman Mataram',
  'Bahan Minuman': 'Distributor Minuman Mataram',
};

function resolveSupplier(category) {
  return SUPPLIER_BY_CATEGORY[category] || 'Toko Sumber Mas Mataram';
}

function formatQty(value) {
  return Number(value).toFixed(3);
}

function formatPrice(value) {
  return Number(value).toFixed(2);
}

function computeMinStock(initialStock, baseUnit) {
  if (baseUnit === 'pcs') {
    return formatQty(Math.max(2, Math.round(initialStock * 0.3)));
  }
  if (initialStock <= 0.5) {
    return '0.200';
  }
  if (initialStock <= 1) {
    return '0.300';
  }
  return formatQty(Math.max(0.5, Math.round(initialStock * 0.25 * 2) / 2));
}

// Sumber resmi: lapak-steak/datascience (update/data-analysis @ fecc3db)
// data/processed/master_bahan.csv (45 bahan baku)
const RAW_DS_INGREDIENTS = [
  ['Ayam Fillet', 'Protein', 'kg', 30, 48000, 25.0, 'Freezer (beku)'],
  ['Kentang', 'Sayur/Umbi', 'kg', 10, 18000, 15.0, 'Suhu ruang, kering'],
  ['Buncis', 'Sayur', 'kg', 6, 16000, 4.0, 'Chiller'],
  ['Wortel', 'Sayur/Umbi', 'kg', 9, 14000, 5.0, 'Chiller'],
  ['Tomat', 'Sayur', 'kg', 6, 15000, 3.0, 'Suhu ruang'],
  ['Saus BPR', 'Saus', 'kg', 30, 45000, 3.0, 'Chiller'],
  ['Saus BBQ', 'Saus', 'kg', 30, 40000, 3.0, 'Chiller'],
  ['Bawang Putih', 'Bumbu', 'kg', 20, 35000, 2.0, 'Suhu ruang, kering'],
  ['Garam', 'Bumbu', 'kg', 365, 10000, 1.0, 'Suhu ruang, kering'],
  ['Lada Bubuk', 'Bumbu', 'kg', 365, 120000, 0.5, 'Suhu ruang, kering'],
  ['Kaldu Bubuk', 'Bumbu', 'kg', 180, 60000, 1.0, 'Suhu ruang, kering'],
  ['Kecap Manis', 'Bumbu', 'kg', 180, 30000, 2.0, 'Suhu ruang'],
  ['Minyak Goreng', 'Minyak', 'kg', 180, 20000, 5.0, 'Suhu ruang'],
  ['Margarin', 'Lemak', 'kg', 90, 35000, 2.0, 'Chiller'],
  ['Bawang Bombay', 'Sayur/Bumbu', 'kg', 15, 30000, 2.0, 'Suhu ruang, kering'],
  ['Roti Burger', 'Bakery', 'kg', 5, 40000, 2.0, 'Suhu ruang'],
  ['Daging Sapi Patty', 'Protein', 'kg', 30, 100000, 3.0, 'Freezer (beku)'],
  ['Selada', 'Sayur', 'kg', 4, 25000, 1.0, 'Chiller'],
  ['Timun', 'Sayur', 'kg', 7, 12000, 2.0, 'Chiller'],
  ['Keju', 'Produk Susu', 'kg', 30, 100000, 1.0, 'Chiller'],
  ['Saus Burger', 'Saus', 'kg', 90, 35000, 1.0, 'Chiller'],
  ['Mayones', 'Saus', 'kg', 90, 45000, 1.0, 'Chiller'],
  ['Macaroni', 'Pasta', 'kg', 365, 25000, 2.0, 'Suhu ruang, kering'],
  ['Keju Cheddar', 'Produk Susu', 'kg', 30, 100000, 1.0, 'Chiller'],
  ['Susu Cair', 'Produk Susu', 'kg', 7, 20000, 3.0, 'Chiller'],
  ['Tepung Terigu', 'Tepung', 'kg', 180, 12000, 2.0, 'Suhu ruang, kering'],
  ['Tepung Roti', 'Tepung', 'kg', 180, 18000, 1.0, 'Suhu ruang, kering'],
  ['Telur', 'Protein', 'kg', 21, 28000, 2.0, 'Chiller'],
  ['Saus Keju', 'Saus', 'kg', 30, 50000, 1.0, 'Chiller'],
  ['Bubuk Kopi', 'Minuman', 'kg', 180, 120000, 1.0, 'Suhu ruang, kering'],
  ['Susu Kental Manis', 'Produk Susu', 'kg', 180, 35000, 2.0, 'Suhu ruang'],
  ['Gula Pasir', 'Pemanis', 'kg', 365, 18000, 3.0, 'Suhu ruang, kering'],
  ['Air', 'Bahan Minuman', 'kg', 30, 1000, 20.0, 'Suhu ruang'],
  ['Es Batu', 'Bahan Minuman', 'kg', 2, 3000, 5.0, 'Freezer'],
  ['Sirup', 'Minuman', 'kg', 180, 25000, 2.0, 'Suhu ruang'],
  ['Teh Celup', 'Minuman', 'kg', 365, 100000, 0.5, 'Suhu ruang, kering'],
  ['Fanta', 'Minuman', 'pcs', 180, 4500, 5.0, 'Suhu ruang'],
  ['Frestea', 'Minuman', 'pcs', 20, 3500, 10.0, 'Suhu ruang'],
  ['Kunyit', 'Rempah', 'pcs', 14, 20000, 10.0, 'Chiller'],
  ['Jahe', 'Rempah', 'kg', 14, 30000, 1.0, 'Chiller'],
  ['Asam Jawa', 'Rempah', 'kg', 180, 30000, 0.5, 'Suhu ruang, kering'],
  ['Gula Merah', 'Pemanis', 'kg', 180, 25000, 1.0, 'Suhu ruang'],
  ['Madu', 'Pemanis', 'kg', 365, 100000, 0.5, 'Suhu ruang'],
  ['Jeruk Nipis', 'Buah', 'kg', 10, 18000, 2.0, 'Chiller'],
  ['Bubuk Milo', 'Minuman', 'kg', 90, 120000, 4.0, 'Suhu ruang, kering'],
];

const DS_INGREDIENTS = RAW_DS_INGREDIENTS.map(
  ([name, category, baseUnit, shelfLifeDays, unitCost, initialStock, storageLocation]) => ({
    name,
    category,
    base_unit: baseUnit,
    shelf_life_days: shelfLifeDays,
    min_stock_threshold: computeMinStock(initialStock, baseUnit),
    default_unit_cost: formatPrice(unitCost),
    storage_location: storageLocation,
    default_supplier: resolveSupplier(category),
    initial_stock: initialStock,
  }),
);

function buildSingleSteakRecipes(sauceName) {
  return [
    { ingredientName: 'Ayam Fillet', qty_per_portion: '0.150' },
    { ingredientName: 'Kentang', qty_per_portion: '0.100' },
    { ingredientName: 'Buncis', qty_per_portion: '0.030' },
    { ingredientName: 'Wortel', qty_per_portion: '0.025' },
    { ingredientName: 'Tomat', qty_per_portion: '0.020' },
    { ingredientName: sauceName, qty_per_portion: '0.010' },
    { ingredientName: 'Bawang Putih', qty_per_portion: '0.005' },
    { ingredientName: 'Garam', qty_per_portion: '0.002' },
    { ingredientName: 'Lada Bubuk', qty_per_portion: '0.001' },
    { ingredientName: 'Kaldu Bubuk', qty_per_portion: '0.002' },
    { ingredientName: 'Kecap Manis', qty_per_portion: '0.005' },
    { ingredientName: 'Minyak Goreng', qty_per_portion: '0.020' },
    { ingredientName: 'Margarin', qty_per_portion: '0.010' },
    { ingredientName: 'Bawang Bombay', qty_per_portion: '0.010' },
  ];
}

function buildDoubleSteakRecipes(sauceName) {
  return [
    { ingredientName: 'Ayam Fillet', qty_per_portion: '0.300' },
    { ingredientName: 'Kentang', qty_per_portion: '0.150' },
    { ingredientName: 'Buncis', qty_per_portion: '0.040' },
    { ingredientName: 'Wortel', qty_per_portion: '0.030' },
    { ingredientName: 'Tomat', qty_per_portion: '0.025' },
    { ingredientName: sauceName, qty_per_portion: '0.015' },
    { ingredientName: 'Bawang Putih', qty_per_portion: '0.008' },
    { ingredientName: 'Garam', qty_per_portion: '0.003' },
    { ingredientName: 'Lada Bubuk', qty_per_portion: '0.002' },
    { ingredientName: 'Kaldu Bubuk', qty_per_portion: '0.003' },
    { ingredientName: 'Kecap Manis', qty_per_portion: '0.008' },
    { ingredientName: 'Minyak Goreng', qty_per_portion: '0.030' },
    { ingredientName: 'Margarin', qty_per_portion: '0.015' },
    { ingredientName: 'Bawang Bombay', qty_per_portion: '0.015' },
  ];
}

// Sumber resmi: data/processed/menu_resep.csv (16 menu, 134 baris resep)
const DS_MENUS = [
  {
    name: 'Chicken Steak Single BPR',
    category: 'Makanan',
    price: '20000.00',
    image_url: '/menu/chicken-single.png',
    options: STEAK_CARB_OPTIONS,
    recipes: buildSingleSteakRecipes('Saus BPR'),
  },
  {
    name: 'Chicken Steak Single BBQ PDS',
    category: 'Makanan',
    price: '20000.00',
    image_url: '/menu/chicken-single.png',
    options: STEAK_CARB_OPTIONS,
    recipes: buildSingleSteakRecipes('Saus BBQ'),
  },
  {
    name: 'Chicken Steak Single BBQ',
    category: 'Makanan',
    price: '20000.00',
    image_url: '/menu/chicken-single.png',
    options: STEAK_CARB_OPTIONS,
    recipes: buildSingleSteakRecipes('Saus BBQ'),
  },
  {
    name: 'Chicken Steak Double BPR',
    category: 'Makanan',
    price: '28000.00',
    image_url: '/menu/chicken-double.jpg',
    options: STEAK_CARB_OPTIONS,
    recipes: buildDoubleSteakRecipes('Saus BPR'),
  },
  {
    name: 'Chicken Steak Double BBQ PDS',
    category: 'Makanan',
    price: '28000.00',
    image_url: '/menu/chicken-double.jpg',
    options: STEAK_CARB_OPTIONS,
    recipes: buildDoubleSteakRecipes('Saus BBQ'),
  },
  {
    name: 'Chicken Steak Double BBQ',
    category: 'Makanan',
    price: '28000.00',
    image_url: '/menu/chicken-double.jpg',
    options: STEAK_CARB_OPTIONS,
    recipes: buildDoubleSteakRecipes('Saus BBQ'),
  },
  {
    name: 'Burger Lapak Spesial',
    category: 'Makanan',
    price: '25000.00',
    image_url: '/menu/burger-spesial.jpg',
    options: null,
    recipes: [
      { ingredientName: 'Roti Burger', qty_per_portion: '0.080' },
      { ingredientName: 'Daging Sapi Patty', qty_per_portion: '0.100' },
      { ingredientName: 'Selada', qty_per_portion: '0.015' },
      { ingredientName: 'Tomat', qty_per_portion: '0.020' },
      { ingredientName: 'Timun', qty_per_portion: '0.015' },
      { ingredientName: 'Keju', qty_per_portion: '0.020' },
      { ingredientName: 'Saus Burger', qty_per_portion: '0.015' },
      { ingredientName: 'Mayones', qty_per_portion: '0.010' },
      { ingredientName: 'Margarin', qty_per_portion: '0.005' },
    ],
  },
  {
    name: 'Chicken Crispy Mac & Cheese',
    category: 'Makanan',
    price: '20000.00',
    image_url: '/menu/mac-cheese.jpg',
    options: null,
    recipes: [
      { ingredientName: 'Ayam Fillet', qty_per_portion: '0.150' },
      { ingredientName: 'Macaroni', qty_per_portion: '0.080' },
      { ingredientName: 'Keju Cheddar', qty_per_portion: '0.035' },
      { ingredientName: 'Susu Cair', qty_per_portion: '0.080' },
      { ingredientName: 'Tepung Terigu', qty_per_portion: '0.025' },
      { ingredientName: 'Tepung Roti', qty_per_portion: '0.020' },
      { ingredientName: 'Telur', qty_per_portion: '0.030' },
      { ingredientName: 'Margarin', qty_per_portion: '0.010' },
      { ingredientName: 'Saus Keju', qty_per_portion: '0.025' },
    ],
  },
  {
    name: 'Es Kopi Susu',
    category: 'Minuman',
    price: '10000.00',
    image_url: '/menu/es-kopi-susu.jpg',
    options: DRINK_ICE_OPTIONS,
    recipes: [
      { ingredientName: 'Bubuk Kopi', qty_per_portion: '0.018' },
      { ingredientName: 'Susu Kental Manis', qty_per_portion: '0.025' },
      { ingredientName: 'Susu Cair', qty_per_portion: '0.100' },
      { ingredientName: 'Gula Pasir', qty_per_portion: '0.015' },
      { ingredientName: 'Air', qty_per_portion: '0.120' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.120' },
    ],
  },
  {
    name: 'Es Milo',
    category: 'Minuman',
    price: '10000.00',
    image_url: '/menu/es-milo.jpg',
    options: DRINK_ICE_OPTIONS,
    recipes: [
      { ingredientName: 'Bubuk Milo', qty_per_portion: '0.020' },
      { ingredientName: 'Susu Kental Manis', qty_per_portion: '0.025' },
      { ingredientName: 'Air', qty_per_portion: '0.120' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.120' },
    ],
  },
  {
    name: 'Es Sirup',
    category: 'Minuman',
    price: '10000.00',
    image_url: '/menu/es-sirup.jpg',
    options: DRINK_ICE_OPTIONS,
    recipes: [
      { ingredientName: 'Sirup', qty_per_portion: '0.030' },
      { ingredientName: 'Air', qty_per_portion: '0.200' },
      { ingredientName: 'Gula Pasir', qty_per_portion: '0.010' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.120' },
    ],
  },
  {
    name: 'Es Teh',
    category: 'Minuman',
    price: '5000.00',
    image_url: '/menu/iced-tea.jpg',
    options: DRINK_ICE_OPTIONS,
    recipes: [
      { ingredientName: 'Teh Celup', qty_per_portion: '0.003' },
      { ingredientName: 'Gula Pasir', qty_per_portion: '0.015' },
      { ingredientName: 'Air', qty_per_portion: '0.200' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.120' },
    ],
  },
  {
    name: 'Fanta',
    category: 'Minuman',
    price: '5000.00',
    image_url: '/menu/fanta.jpg',
    options: null,
    recipes: [
      { ingredientName: 'Fanta', qty_per_portion: '1.000' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.100' },
    ],
  },
  {
    name: 'Frestea',
    category: 'Minuman',
    price: '6000.00',
    image_url: '/menu/frestea.jpg',
    options: null,
    recipes: [
      { ingredientName: 'Frestea', qty_per_portion: '1.000' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.100' },
    ],
  },
  {
    name: 'Jamu Segar Waras',
    category: 'Minuman',
    price: '10000.00',
    image_url: '/menu/jamu-segar.jpg',
    options: null,
    recipes: [
      { ingredientName: 'Kunyit', qty_per_portion: '0.025' },
      { ingredientName: 'Jahe', qty_per_portion: '0.010' },
      { ingredientName: 'Asam Jawa', qty_per_portion: '0.008' },
      { ingredientName: 'Gula Merah', qty_per_portion: '0.020' },
      { ingredientName: 'Madu', qty_per_portion: '0.010' },
      { ingredientName: 'Air', qty_per_portion: '0.200' },
    ],
  },
  {
    name: 'Jeruk Nipis',
    category: 'Minuman',
    price: '6000.00',
    image_url: '/menu/jeruk-nipis.jpg',
    options: DRINK_ICE_OPTIONS,
    recipes: [
      { ingredientName: 'Jeruk Nipis', qty_per_portion: '0.040' },
      { ingredientName: 'Gula Pasir', qty_per_portion: '0.020' },
      { ingredientName: 'Air', qty_per_portion: '0.200' },
      { ingredientName: 'Es Batu', qty_per_portion: '0.120' },
    ],
  },
];

// 5 bahan segar dipecah menjadi 2 batch FIFO (1 WARNING + 1 SAFE) agar pantau usia simpan realistis
const WARNING_SPLIT_MAP = {
  Kentang: { warnQty: 5.0, warnDaysAgo: 9 },
  Buncis: { warnQty: 1.5, warnDaysAgo: 5 },
  Wortel: { warnQty: 2.0, warnDaysAgo: 8 },
  Tomat: { warnQty: 1.0, warnDaysAgo: 5 },
  Selada: { warnQty: 0.4, warnDaysAgo: 3 },
};

function buildStarterBatches() {
  const batches = [];

  for (const item of DS_INGREDIENTS) {
    const split = WARNING_SPLIT_MAP[item.name];
    if (split && item.initial_stock > split.warnQty) {
      const freshQty = item.initial_stock - split.warnQty;
      batches.push({
        name: item.name,
        qty: formatQty(split.warnQty),
        daysAgo: split.warnDaysAgo,
        shelfDays: item.shelf_life_days,
        notes: 'Seed batch awal DS (mendekati batas simpan)',
      });
      batches.push({
        name: item.name,
        qty: formatQty(freshQty),
        daysAgo: 0,
        shelfDays: item.shelf_life_days,
        notes: 'Seed batch awal DS (segar)',
      });
    } else {
      batches.push({
        name: item.name,
        qty: formatQty(item.initial_stock),
        daysAgo: 0,
        shelfDays: item.shelf_life_days,
        notes: 'Seed batch awal DS (segar)',
      });
    }
  }

  return batches;
}

module.exports = {
  DS_INGREDIENTS,
  DS_MENUS,
  buildStarterBatches,
};
