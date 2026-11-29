const bcrypt = require('bcryptjs');
const { Client } = require('pg');
const env = require('../../config/env');
const logger = require('../../config/logger');

const SALT_ROUNDS = 10;

const STEAK_OPTIONS = [
  { key: 'sauce', name: 'Saus', values: ['Blackpepper', 'BBQ Original', 'BBQ Pedas'] },
  { key: 'carb', name: 'Karbo', values: ['Nasi Putih Pulen', 'Kentang Goreng Renyah'] },
];

const STARTER_INGREDIENTS = [
  {
    name: 'Kentang Kupas',
    category: 'Pelengkap',
    base_unit: 'kg',
    shelf_life_days: 7,
    min_stock_threshold: '5.000',
    default_unit_cost: '28000.00',
    storage_location: 'Chiller',
    default_supplier: 'Pasar Mandalika',
  },
  {
    name: 'Buncis Segar',
    category: 'Sayuran',
    base_unit: 'kg',
    shelf_life_days: 4,
    min_stock_threshold: '2.000',
    default_unit_cost: '18000.00',
    storage_location: 'Chiller',
    default_supplier: 'Pasar Mandalika',
  },
  {
    name: 'Wortel Segar',
    category: 'Sayuran',
    base_unit: 'kg',
    shelf_life_days: 7,
    min_stock_threshold: '2.000',
    default_unit_cost: '15000.00',
    storage_location: 'Chiller',
    default_supplier: 'Pasar Mandalika',
  },
  {
    name: 'Tomat Segar',
    category: 'Sayuran',
    base_unit: 'kg',
    shelf_life_days: 4,
    min_stock_threshold: '2.000',
    default_unit_cost: '17000.00',
    storage_location: 'Chiller',
    default_supplier: 'Pasar Mandalika',
  },
  {
    name: 'Dada Ayam Fillet',
    category: 'Ayam',
    base_unit: 'kg',
    shelf_life_days: 3,
    min_stock_threshold: '5.000',
    default_unit_cost: '48000.00',
    storage_location: 'Freezer',
    default_supplier: 'Pemasok Ayam Mataram',
  },
  {
    name: 'Saus Blackpepper',
    category: 'Saus',
    base_unit: 'liter',
    shelf_life_days: 14,
    min_stock_threshold: '2.000',
    default_unit_cost: '62000.00',
    storage_location: 'Chiller',
    default_supplier: 'Dapur Pusat',
  },
  {
    name: 'Saus BBQ',
    category: 'Saus',
    base_unit: 'liter',
    shelf_life_days: 14,
    min_stock_threshold: '2.000',
    default_unit_cost: '62500.00',
    storage_location: 'Chiller',
    default_supplier: 'Dapur Pusat',
  },
  {
    name: 'Minyak Goreng',
    category: 'Pelengkap',
    base_unit: 'liter',
    shelf_life_days: 30,
    min_stock_threshold: '5.000',
    default_unit_cost: '18000.00',
    storage_location: 'Gudang',
    default_supplier: 'Toko Sumber Mas',
  },
];

const STARTER_MENUS = [
  {
    name: 'Chicken Steak Single',
    category: 'Makanan',
    price: '18000.00',
    image_url: '/menu/chicken-single.png',
    options: STEAK_OPTIONS,
    recipes: [
      { ingredientName: 'Dada Ayam Fillet', qty_per_portion: '0.150' },
      { ingredientName: 'Kentang Kupas', qty_per_portion: '0.100' },
      { ingredientName: 'Buncis Segar', qty_per_portion: '0.050' },
      { ingredientName: 'Wortel Segar', qty_per_portion: '0.050' },
      { ingredientName: 'Saus Blackpepper', qty_per_portion: '0.030' },
    ],
  },
  {
    name: 'Chicken Steak Double',
    category: 'Makanan',
    price: '25000.00',
    image_url: '/menu/chicken-double.jpg',
    options: STEAK_OPTIONS,
    recipes: [
      { ingredientName: 'Dada Ayam Fillet', qty_per_portion: '0.300' },
      { ingredientName: 'Kentang Kupas', qty_per_portion: '0.150' },
      { ingredientName: 'Buncis Segar', qty_per_portion: '0.050' },
      { ingredientName: 'Wortel Segar', qty_per_portion: '0.050' },
      { ingredientName: 'Saus Blackpepper', qty_per_portion: '0.050' },
    ],
  },
  {
    name: 'Es Teh',
    category: 'Minuman',
    price: '5000.00',
    image_url: '/menu/iced-tea.jpg',
    options: null,
    recipes: [],
  },
  {
    name: 'Air Mineral',
    category: 'Minuman',
    price: '4000.00',
    image_url: '/menu/mineral-water.jpg',
    options: null,
    recipes: [],
  },
];

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  if (connectionString.includes('sslmode=disable')) return false;
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  return !isLocal;
}

async function ensureUser(client, { username, email, password, full_name, role, updated_by = null }) {
  const existing = await client.query(
    'SELECT id FROM users WHERE LOWER(username) = LOWER($1)',
    [username],
  );
  if (existing.rows.length > 0) {
    return { id: existing.rows[0].id, created: false };
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const inserted = await client.query(
    `INSERT INTO users (username, email, password_hash, full_name, role, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [username, email, passwordHash, full_name, role, updated_by],
  );
  return { id: inserted.rows[0].id, created: true };
}

async function ensureIngredient(client, item, ownerId) {
  const existing = await client.query(
    'SELECT id FROM ingredients WHERE LOWER(name) = LOWER($1) AND is_active = true',
    [item.name],
  );
  if (existing.rows.length > 0) {
    return { id: existing.rows[0].id, created: false };
  }

  const inserted = await client.query(
    `INSERT INTO ingredients (
       name, category, base_unit, shelf_life_days,
       min_stock_threshold, default_unit_cost, storage_location, default_supplier, updated_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      item.name,
      item.category,
      item.base_unit,
      item.shelf_life_days,
      item.min_stock_threshold,
      item.default_unit_cost,
      item.storage_location,
      item.default_supplier,
      ownerId,
    ],
  );
  return { id: inserted.rows[0].id, created: true };
}

async function ensureMenu(client, menu, ownerId) {
  const existing = await client.query(
    'SELECT id FROM menus WHERE LOWER(name) = LOWER($1) AND is_active = true',
    [menu.name],
  );
  if (existing.rows.length > 0) {
    return { id: existing.rows[0].id, created: false };
  }

  const inserted = await client.query(
    `INSERT INTO menus (name, category, price, image_url, options, updated_by)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     RETURNING id`,
    [
      menu.name,
      menu.category,
      menu.price,
      menu.image_url,
      menu.options ? JSON.stringify(menu.options) : null,
      ownerId,
    ],
  );
  return { id: inserted.rows[0].id, created: true };
}

async function seedDatabase() {
  const connectionString = env.directUrl || env.databaseUrl;
  if (!connectionString) {
    throw new Error('DIRECT_URL atau DATABASE_URL belum dikonfigurasi pada file .env');
  }

  const ownerPassword = process.env.SEED_OWNER_PASSWORD || 'LapakSteak123!';
  const staffPassword = process.env.SEED_STAFF_PASSWORD || 'LapakSteak123!';

  const client = new Client({
    connectionString,
    ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
  });

  await client.connect();

  try {
    await client.query('BEGIN');

    const owner = await ensureUser(client, {
      username: 'yulia',
      email: 'yulia@lapaksteak.example.com',
      password: ownerPassword,
      full_name: 'Yulia Agustin',
      role: 'owner',
    });

    const staff = await ensureUser(client, {
      username: 'budi',
      email: null,
      password: staffPassword,
      full_name: 'Budi Santoso',
      role: 'staff',
      updated_by: owner.id,
    });

    const ingredientMap = new Map();
    let ingredientsCreated = 0;

    for (const item of STARTER_INGREDIENTS) {
      const result = await ensureIngredient(client, item, owner.id);
      ingredientMap.set(item.name, { ...item, id: result.id });
      if (result.created) ingredientsCreated += 1;
    }

    let menusCreated = 0;
    let recipesCreated = 0;

    for (const menu of STARTER_MENUS) {
      const result = await ensureMenu(client, menu, owner.id);
      if (result.created) menusCreated += 1;

      for (const recipe of menu.recipes) {
        const ingredient = ingredientMap.get(recipe.ingredientName);
        if (!ingredient) continue;

        const recipeRes = await client.query(
          `INSERT INTO menu_recipes (menu_id, ingredient_id, qty_per_portion)
           VALUES ($1, $2, $3)
           ON CONFLICT (menu_id, ingredient_id) DO NOTHING
           RETURNING id`,
          [result.id, ingredient.id, recipe.qty_per_portion],
        );
        if (recipeRes.rows.length > 0) recipesCreated += 1;
      }
    }

    const batchCountRes = await client.query('SELECT COUNT(*)::int AS count FROM stock_batches');
    let batchesCreated = 0;

    if (batchCountRes.rows[0].count === 0) {
      const starterBatches = [
        { name: 'Kentang Kupas', qty: '4.000', daysAgo: 6, shelfDays: 7, notes: 'Seed batch awal (mendekati batas simpan)' },
        { name: 'Kentang Kupas', qty: '6.000', daysAgo: 1, shelfDays: 7, notes: 'Seed batch awal (segar)' },
        { name: 'Buncis Segar', qty: '3.000', daysAgo: 3, shelfDays: 4, notes: 'Seed batch awal (mendekati batas simpan)' },
        { name: 'Wortel Segar', qty: '4.000', daysAgo: 1, shelfDays: 7, notes: 'Seed batch awal (segar)' },
        { name: 'Tomat Segar', qty: '2.500', daysAgo: 1, shelfDays: 4, notes: 'Seed batch awal (segar)' },
        { name: 'Dada Ayam Fillet', qty: '8.000', daysAgo: 0, shelfDays: 3, notes: 'Seed batch awal (segar)' },
      ];

      for (const entry of starterBatches) {
        const ingredient = ingredientMap.get(entry.name);
        if (!ingredient) continue;

        const batchRes = await client.query(
          `INSERT INTO stock_batches (
             ingredient_id, initial_qty, remaining_qty, unit_cost,
             received_at, expired_at, created_by
           )
           VALUES (
             $1, $2, $2, $3,
             NOW() - ($4 * INTERVAL '1 day'),
             NOW() + (($5 - $4) * INTERVAL '1 day'),
             $6
           )
           RETURNING id`,
          [
            ingredient.id,
            entry.qty,
            ingredient.default_unit_cost,
            entry.daysAgo,
            entry.shelfDays,
            owner.id,
          ],
        );

        await client.query(
          `INSERT INTO stock_mutations (
             ingredient_id, batch_id, type, qty, source, notes, created_by
           )
           VALUES ($1, $2, 'in', $3, 'manual', $4, $5)`,
          [ingredient.id, batchRes.rows[0].id, entry.qty, entry.notes, owner.id],
        );
        batchesCreated += 1;
      }
    }

    await client.query('COMMIT');

    logger.info(
      {
        usersCreated: Number(owner.created) + Number(staff.created),
        ingredientsCreated,
        menusCreated,
        recipesCreated,
        batchesCreated,
      },
      'Database seed completed (idempotent)',
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seedDatabase().catch((err) => {
  logger.error({ err }, 'Database seed failed');
  process.exit(1);
});