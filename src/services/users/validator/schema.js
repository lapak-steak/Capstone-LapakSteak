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

const createUserSchema = Joi.object({
  username: Joi.string()
    .trim()
    .min(3)
    .max(50)
    .pattern(/^[a-zA-Z0-9._-]+$/)
    .messages({
      'string.pattern.base': 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung',
    })
    .required(),
  password: Joi.string().min(8).max(128).required(),
  full_name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().lowercase().email().max(120).allow(null).default(null),
  role: Joi.string().valid('owner', 'staff').default('staff'),
}).custom((value, helpers) => {
  if (value.password.toLowerCase() === value.username.toLowerCase()) {
    return helpers.message('Kata sandi tidak boleh sama dengan username');
  }
  return value;
});

const updateUserSchema = Joi.object({
  full_name: Joi.string().trim().min(2).max(100).optional(),
  email: Joi.string().trim().lowercase().email().max(120).allow(null).optional(),
  is_active: Joi.boolean().optional(),
  password: Joi.string().min(8).max(128).optional(),
})
  .min(1)
  .messages({
    'object.min': 'Minimal satu field harus diisi untuk memperbarui pengguna',
  });

module.exports = {
  userIdParamSchema,
  listUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
};