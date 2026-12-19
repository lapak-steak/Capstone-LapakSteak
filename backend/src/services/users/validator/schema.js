const Joi = require('joi');

const userIdParamSchema = Joi.object({
  id: Joi.string().uuid().required(),
});

const listUsersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  role: Joi.string().valid('owner', 'staff').optional(),
  is_active: Joi.boolean().optional(),
});

const fullNameField = Joi.string()
  .trim()
  .min(2)
  .max(100)
  .messages({
    'string.base': 'Nama lengkap harus berupa teks',
    'string.empty': 'Nama lengkap wajib diisi',
    'string.min': 'Nama lengkap minimal 2 karakter',
    'string.max': 'Nama lengkap maksimal 100 karakter',
    'any.required': 'Nama lengkap wajib diisi',
  });

const emailField = Joi.string()
  .trim()
  .lowercase()
  .email()
  .max(120)
  .allow(null)
  .messages({
    'string.base': 'Format email tidak valid (contoh: nama@email.com)',
    'string.empty': 'Format email tidak valid (contoh: nama@email.com)',
    'string.email': 'Format email tidak valid (contoh: nama@email.com)',
    'string.max': 'Email maksimal 120 karakter',
  });

const passwordBaseField = Joi.string()
  .min(8)
  .max(128)
  .messages({
    'string.base': 'Kata sandi harus berupa teks',
    'string.empty': 'Kata sandi wajib diisi',
    'string.min': 'Kata sandi minimal 8 karakter',
    'string.max': 'Kata sandi maksimal 128 karakter',
    'any.required': 'Kata sandi wajib diisi',
  });

function rejectPasswordMatchingUsername(value, helpers) {
  const parent = helpers.state.ancestors[0];
  if (
    typeof parent?.username === 'string' &&
    value.toLowerCase() === parent.username.trim().toLowerCase()
  ) {
    return helpers.message('Kata sandi tidak boleh sama dengan nama pengguna');
  }
  return value;
}

const createUserSchema = Joi.object({
  username: Joi.string()
    .trim()
    .min(3)
    .max(50)
    .pattern(/^[a-zA-Z0-9._-]+$/)
    .messages({
      'string.base': 'Nama pengguna harus berupa teks',
      'string.empty': 'Nama pengguna wajib diisi',
      'string.min': 'Nama pengguna minimal 3 karakter',
      'string.max': 'Nama pengguna maksimal 50 karakter',
      'string.pattern.base': 'Nama pengguna hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung',
      'any.required': 'Nama pengguna wajib diisi',
    })
    .required(),
  password: passwordBaseField.custom(rejectPasswordMatchingUsername).required(),
  full_name: fullNameField.required(),
  email: emailField.default(null),
  role: Joi.string()
    .valid('owner', 'staff')
    .default('staff')
    .messages({
      'any.only': 'Peran hanya boleh diisi owner atau staff',
    }),
});

const updateUserSchema = Joi.object({
  full_name: fullNameField.optional(),
  email: emailField.optional(),
  is_active: Joi.boolean().optional().messages({
    'boolean.base': 'Status aktif tidak valid',
  }),
  password: passwordBaseField.optional(),
})
  .min(1)
  .messages({
    'object.min': 'Minimal satu kolom harus diisi untuk memperbarui pengguna',
  });

module.exports = {
  userIdParamSchema,
  listUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
};