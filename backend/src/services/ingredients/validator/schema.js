const Joi = require('joi');

const INGREDIENT_SORT_WHITELIST = [
  'name:asc',
  'name:desc',
  'current_stock:asc',
  'current_stock:desc',
  'created_at:desc',
];

const ingredientIdParamSchema = Joi.object({
  id: Joi.string().uuid().required(),
});

const listIngredientsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().trim().max(100).empty('').optional(),
  category: Joi.string().trim().max(50).empty('').optional(),
  low_stock_only: Joi.boolean().optional(),
  is_active: Joi.boolean().default(true),
  sort: Joi.string()
    .valid(...INGREDIENT_SORT_WHITELIST)
    .default('name:asc'),
});

const ingredientBodySchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  category: Joi.string().trim().max(50).empty('').allow(null).default(null),
  base_unit: Joi.string()
    .trim()
    .lowercase()
    .min(1)
    .max(20)
    .pattern(/^[a-z0-9._-]+$/)
    .messages({
      'string.pattern.base': 'Satuan dasar hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung',
    })
    .required(),
  shelf_life_days: Joi.number().integer().min(1).max(3650).required(),
  min_stock_threshold: Joi.number().min(0).max(9999999).default(0),
  default_unit_cost: Joi.number().min(0).max(9999999999).allow(null).default(null),
  storage_location: Joi.string().trim().max(50).empty('').allow(null).default(null),
  default_supplier: Joi.string().trim().max(100).empty('').allow(null).default(null),
});

module.exports = {
  INGREDIENT_SORT_WHITELIST,
  ingredientIdParamSchema,
  listIngredientsQuerySchema,
  ingredientBodySchema,
};