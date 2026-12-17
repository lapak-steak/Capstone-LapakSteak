const bcrypt = require('bcryptjs');
const { ConflictError, InvariantError, NotFoundError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const userRepository = require('../repositories/userRepository');

const BCRYPT_ROUNDS = 10;

function createUserController({ repository = userRepository } = {}) {
  async function getMe(req, res) {
    const user = await repository.findById(req.user.id);
    if (!user) {
      throw new NotFoundError('Pengguna tidak ditemukan', { code: 'USER_NOT_FOUND' });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Profil berhasil diambil',
      data: user,
    });
  }

  async function listUsers(req, res) {
    const { page, limit, role, is_active: isActive } = req.query;
    const { users, total } = await repository.findAll({ page, limit, role, isActive });
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Daftar pengguna berhasil diambil',
      data: users,
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    });
  }

  async function createUser(req, res) {
    const { username, password, full_name: fullName, email, role } = req.body;
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const created = await repository.createUser({
      username,
      email,
      passwordHash,
      fullName,
      role,
      updatedBy: req.user.id,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Akun pengguna berhasil dibuat',
      data: created,
    });
  }

  async function updateUser(req, res) {
    const { id } = req.params;
    const { full_name: fullName, email, is_active: isActive, password } = req.body;
    const hasEmail = Object.hasOwn(req.body, 'email');

    const existing = await repository.findById(id);
    if (!existing) {
      throw new NotFoundError('Pengguna tidak ditemukan', { code: 'USER_NOT_FOUND' });
    }

    if (password !== undefined && password.toLowerCase() === existing.username.toLowerCase()) {
      throw new InvariantError('Kata sandi tidak boleh sama dengan nama pengguna', {
        code: 'VALIDATION_ERROR',
        errors: [
          {
            field: 'password',
            message: 'Kata sandi tidak boleh sama dengan nama pengguna',
          },
        ],
      });
    }

    const passwordHash = password !== undefined ? await bcrypt.hash(password, BCRYPT_ROUNDS) : undefined;

    const result = await repository.updateUser({
      id,
      fullName,
      email,
      hasEmail,
      isActive,
      passwordHash,
      updatedBy: req.user.id,
    });

    if (result.status === 'not_found') {
      throw new NotFoundError('Pengguna tidak ditemukan', { code: 'USER_NOT_FOUND' });
    }

    if (result.status === 'last_active_owner') {
      throw new ConflictError('Tidak dapat menonaktifkan akun pemilik aktif terakhir', {
        code: 'LAST_ACTIVE_OWNER',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Pengguna berhasil diperbarui',
      data: result.user,
    });
  }

  return {
    getMe,
    listUsers,
    createUser,
    updateUser,
  };
}

module.exports = {
  createUserController,
};