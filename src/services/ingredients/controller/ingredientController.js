const { NotFoundError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const ingredientRepository = require('../repositories/ingredientRepository');

function createIngredientController({ repository = ingredientRepository } = {}) {
  async function listIngredients(req, res) {
    const {
      page,
      limit,
      search,
      category,
      low_stock_only: lowStockOnly,
      is_active: isActive,
      sort,
    } = req.query;

    const { ingredients, total } = await repository.findAll({
      page,
      limit,
      search,
      category,
      lowStockOnly,
      isActive,
      sort,
    });

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Daftar bahan baku berhasil diambil',
      data: ingredients,
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    });
  }

  async function getIngredientById(req, res) {
    const { id } = req.params;
    const ingredient = await repository.findById(id, { includeActiveBatches: true });

    if (!ingredient) {
      throw new NotFoundError('Bahan baku tidak ditemukan', {
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Detail bahan baku berhasil diambil',
      data: ingredient,
    });
  }

  async function createIngredient(req, res) {
    const {
      name,
      category,
      base_unit: baseUnit,
      shelf_life_days: shelfLifeDays,
      min_stock_threshold: minStockThreshold,
      default_unit_cost: defaultUnitCost,
      storage_location: storageLocation,
      default_supplier: defaultSupplier,
    } = req.body;

    const created = await repository.createIngredient({
      name,
      category,
      baseUnit,
      shelfLifeDays,
      minStockThreshold,
      defaultUnitCost,
      storageLocation,
      defaultSupplier,
      updatedBy: req.user.id,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Bahan baku berhasil ditambahkan',
      data: created,
    });
  }

  async function updateIngredient(req, res) {
    const { id } = req.params;
    const {
      name,
      category,
      base_unit: baseUnit,
      shelf_life_days: shelfLifeDays,
      min_stock_threshold: minStockThreshold,
      default_unit_cost: defaultUnitCost,
      storage_location: storageLocation,
      default_supplier: defaultSupplier,
    } = req.body;

    const updated = await repository.updateIngredient({
      id,
      name,
      category,
      baseUnit,
      shelfLifeDays,
      minStockThreshold,
      defaultUnitCost,
      storageLocation,
      defaultSupplier,
      updatedBy: req.user.id,
    });

    if (!updated) {
      throw new NotFoundError('Bahan baku tidak ditemukan', {
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Bahan baku berhasil diperbarui',
      data: updated,
    });
  }

  async function deleteIngredient(req, res) {
    const { id } = req.params;
    const deleted = await repository.softDeleteIngredient({
      id,
      updatedBy: req.user.id,
    });

    if (!deleted) {
      throw new NotFoundError('Bahan baku tidak ditemukan', {
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Bahan baku berhasil dinonaktifkan',
      data: deleted,
    });
  }

  return {
    listIngredients,
    getIngredientById,
    createIngredient,
    updateIngredient,
    deleteIngredient,
  };
}

module.exports = {
  createIngredientController,
};