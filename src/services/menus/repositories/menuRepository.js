const { getPool } = require('../../../config/database');
const { ConflictError, NotFoundError } = require('../../../exceptions');
const { formatDecimal, formatMoney } = require('../../../utils/units');

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE_URL is not configured');
  }
  return pool;
}

function mapUniqueViolation(err) {
  if (!err || err.code !== '23505') {
    return null;
  }

  return new ConflictError('Nama menu aktif sudah terdaftar', {
    code: 'DUPLICATE_MENU',
  });
}

function formatRecipeRow(row) {
  return {
    ingredient_id: row.ingredient_id,
    ingredient_name: row.ingredient_name,
    base_unit: row.base_unit,
    qty_per_portion: formatDecimal(row.qty_per_portion, 3),
  };
}

function formatMenuRow(row, recipes = []) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    price: formatMoney(row.price),
    image_url: row.image_url,
    options: row.options ?? null,
    is_active: row.is_active,
    recipes,
  };
}

async function fetchRecipesByMenuIds(executor, menuIds) {
  const map = new Map();
  if (!Array.isArray(menuIds) || menuIds.length === 0) {
    return map;
  }

  const { rows } = await executor.query(
    `SELECT
       mr.menu_id,
       mr.ingredient_id,
       i.name AS ingredient_name,
       i.base_unit,
       mr.qty_per_portion
     FROM menu_recipes mr
     INNER JOIN ingredients i ON i.id = mr.ingredient_id
     WHERE mr.menu_id = ANY($1::uuid[])
     ORDER BY LOWER(i.name) ASC, mr.ingredient_id ASC`,
    [menuIds],
  );

  for (const row of rows) {
    const list = map.get(row.menu_id) || [];
    list.push(formatRecipeRow(row));
    map.set(row.menu_id, list);
  }

  return map;
}

async function findAll({ category, isActive = true } = {}) {
  const pool = requirePool();
  const conditions = [];
  const params = [];

  if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`is_active = $${params.length}`);
  }

  if (category) {
    params.push(category);
    conditions.push(`LOWER(category) = LOWER($${params.length})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT id, name, category, price, image_url, options, is_active
     FROM menus
     ${whereClause}
     ORDER BY LOWER(category) ASC NULLS LAST, LOWER(name) ASC, id ASC`,
    params,
  );

  const menuIds = rows.map((row) => row.id);
  const recipesByMenu = await fetchRecipesByMenuIds(pool, menuIds);

  return rows.map((row) => formatMenuRow(row, recipesByMenu.get(row.id) || []));
}

async function findById(id, executor = null) {
  const db = executor || requirePool();
  const { rows } = await db.query(
    `SELECT id, name, category, price, image_url, options, is_active
     FROM menus
     WHERE id = $1
     LIMIT 1`,
    [id],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  const recipesByMenu = await fetchRecipesByMenuIds(db, [row.id]);
  return formatMenuRow(row, recipesByMenu.get(row.id) || []);
}

async function createMenu({
  name,
  category = null,
  price,
  imageUrl = null,
  options = null,
  updatedBy,
}) {
  const pool = requirePool();

  try {
    const { rows } = await pool.query(
      `INSERT INTO menus (name, category, price, image_url, options, updated_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       RETURNING id, name, category, price, image_url, options, is_active`,
      [
        name,
        category,
        formatMoney(price),
        imageUrl,
        options ? JSON.stringify(options) : null,
        updatedBy,
      ],
    );

    return formatMenuRow(rows[0], []);
  } catch (err) {
    const conflict = mapUniqueViolation(err);
    if (conflict) {
      throw conflict;
    }
    throw err;
  }
}

async function updateMenu({
  id,
  name,
  category = null,
  price,
  imageUrl = null,
  options = null,
  updatedBy,
}) {
  const pool = requirePool();

  try {
    const { rows } = await pool.query(
      `UPDATE menus
       SET name = $1,
           category = $2,
           price = $3,
           image_url = $4,
           options = $5::jsonb,
           updated_by = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING id`,
      [
        name,
        category,
        formatMoney(price),
        imageUrl,
        options ? JSON.stringify(options) : null,
        updatedBy,
        id,
      ],
    );

    if (rows.length === 0) {
      return null;
    }

    return findById(id);
  } catch (err) {
    const conflict = mapUniqueViolation(err);
    if (conflict) {
      throw conflict;
    }
    throw err;
  }
}

async function updateAvailability({ id, isActive, updatedBy }) {
  const pool = requirePool();

  try {
    const { rows } = await pool.query(
      `UPDATE menus
       SET is_active = $1,
           updated_by = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING id`,
      [isActive, updatedBy, id],
    );

    if (rows.length === 0) {
      return null;
    }

    return findById(id);
  } catch (err) {
    const conflict = mapUniqueViolation(err);
    if (conflict) {
      throw conflict;
    }
    throw err;
  }
}

async function softDeleteMenu({ id, updatedBy }) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `UPDATE menus
     SET is_active = false,
         updated_by = $2,
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, is_active`,
    [id, updatedBy],
  );

  return rows[0] || null;
}

async function replaceRecipes({ menuId, recipes, updatedBy }) {
  const pool = requirePool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: menuRows } = await client.query(
      'SELECT id FROM menus WHERE id = $1 FOR UPDATE',
      [menuId],
    );

    if (menuRows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const ingredientIds = recipes.map((item) => item.ingredient_id);
    const { rows: ingredientRows } = await client.query(
      'SELECT id, is_active FROM ingredients WHERE id = ANY($1::uuid[])',
      [ingredientIds],
    );

    const foundById = new Map(ingredientRows.map((row) => [row.id, row]));
    for (const id of ingredientIds) {
      const ingredient = foundById.get(id);
      if (!ingredient) {
        throw new NotFoundError('Salah satu bahan baku pada resep tidak ditemukan', {
          code: 'INGREDIENT_NOT_FOUND',
        });
      }
      if (!ingredient.is_active) {
        throw new ConflictError('Bahan baku nonaktif tidak dapat dimasukkan ke resep menu', {
          code: 'INGREDIENT_INACTIVE',
        });
      }
    }

    await client.query('DELETE FROM menu_recipes WHERE menu_id = $1', [menuId]);

    const qtys = recipes.map((item) => formatDecimal(item.qty_per_portion, 3));
    await client.query(
      `INSERT INTO menu_recipes (menu_id, ingredient_id, qty_per_portion)
       SELECT $1::uuid, u.ingredient_id, u.qty_per_portion
       FROM UNNEST($2::uuid[], $3::numeric[]) AS u(ingredient_id, qty_per_portion)`,
      [menuId, ingredientIds, qtys],
    );

    await client.query(
      'UPDATE menus SET updated_by = $2, updated_at = NOW() WHERE id = $1',
      [menuId, updatedBy],
    );

    const updatedMenu = await findById(menuId, client);
    await client.query('COMMIT');
    return updatedMenu;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  findAll,
  findById,
  createMenu,
  updateMenu,
  updateAvailability,
  softDeleteMenu,
  replaceRecipes,
};
