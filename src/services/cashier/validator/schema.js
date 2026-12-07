const Joi = require('joi');
const { validateCalendarDate } = require('../../stocks/validator/schema');

const listCashierTransactionsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  start_date: Joi.string().custom(validateCalendarDate).optional(),
  end_date: Joi.string().custom(validateCalendarDate).optional(),
  service_type: Joi.string().valid('dine_in', 'takeaway').optional(),
}).custom((value, helpers) => {
  if (value.start_date && value.end_date && value.start_date > value.end_date) {
    return helpers.message('start_date tidak boleh lebih besar dari end_date');
  }
  return value;
});

const cashierOrderItemSchema = Joi.object({
  menu_id: Joi.string().uuid().required(),
  portions: Joi.number().integer().min(1).max(500).required(),
  selected_options: Joi.object()
    .pattern(Joi.string().trim().min(1).max(40), Joi.string().trim().min(1).max(100))
    .allow(null)
    .default(null),
});

const createCashierTransactionBodySchema = Joi.object({
  service_type: Joi.string().valid('dine_in', 'takeaway').default('dine_in'),
  customer_name: Joi.string().trim().max(100).empty('').allow(null).default(null),
  table_label: Joi.string().trim().max(40).empty('').allow(null).default(null),
  notes: Joi.string().trim().max(500).empty('').allow(null).default(null),
  items: Joi.array().items(cashierOrderItemSchema).min(1).max(50).required(),
}).custom((value, helpers) => {
  if (value.service_type === 'dine_in' && !value.table_label) {
    return helpers.message('table_label wajib diisi untuk pesanan dine_in');
  }
  return value;
});

module.exports = {
  listCashierTransactionsQuerySchema,
  createCashierTransactionBodySchema,
};
