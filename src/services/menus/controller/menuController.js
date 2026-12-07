const { NotFoundError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const menuRepository = require('../repositories/menuRepository');

function createMenuController({ repository = menuRepository } = {}) {
  async function listMenus(req, res) {
    const { category, is_active: isActive } = req.query;
    const menus = await repository.findAll({ category, isActive });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Daftar menu berhasil diambil',
      data: menus,
    });
  }

  async function createMenu(req, res) {
    const {
      name,
      category,
      price,
      image_url: imageUrl,
      options,
    } = req.body;

    const created = await repository.createMenu({
      name,
      category,
      price,
      imageUrl,
      options,
      updatedBy: req.user.id,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Menu berhasil ditambahkan',
      data: created,
    });
  }

  async function updateMenu(req, res) {
    const { id } = req.params;
    const {
      name,
      category,
      price,
      image_url: imageUrl,
      options,
    } = req.body;

    const updated = await repository.updateMenu({
      id,
      name,
      category,
      price,
      imageUrl,
      options,
      updatedBy: req.user.id,
    });

    if (!updated) {
      throw new NotFoundError('Menu tidak ditemukan', {
        code: 'MENU_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Menu berhasil diperbarui',
      data: updated,
    });
  }

  async function deleteMenu(req, res) {
    const { id } = req.params;
    const deleted = await repository.softDeleteMenu({
      id,
      updatedBy: req.user.id,
    });

    if (!deleted) {
      throw new NotFoundError('Menu tidak ditemukan', {
        code: 'MENU_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Menu berhasil dinonaktifkan',
      data: deleted,
    });
  }

  async function updateMenuAvailability(req, res) {
    const { id } = req.params;
    const { is_active: isActive } = req.body;

    const updated = await repository.updateAvailability({
      id,
      isActive,
      updatedBy: req.user.id,
    });

    if (!updated) {
      throw new NotFoundError('Menu tidak ditemukan', {
        code: 'MENU_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Status ketersediaan menu berhasil diperbarui',
      data: updated,
    });
  }

  async function updateMenuRecipes(req, res) {
    const { id } = req.params;
    const { recipes } = req.body;

    const updated = await repository.replaceRecipes({
      menuId: id,
      recipes,
      updatedBy: req.user.id,
    });

    if (!updated) {
      throw new NotFoundError('Menu tidak ditemukan', {
        code: 'MENU_NOT_FOUND',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Resep menu berhasil diperbarui',
      data: updated,
    });
  }

  return {
    listMenus,
    createMenu,
    updateMenu,
    deleteMenu,
    updateMenuAvailability,
    updateMenuRecipes,
  };
}

module.exports = {
  createMenuController,
};
