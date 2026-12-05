const Joi = require('joi');
const { validateCalendarDate } = require('../../stocks/validator/schema');

function validateDateRange(value, helpers) {
  if (value.start_date && value.end_date && value.start_date > value.end_date) {
    return helpers.message('start_date tidak boleh lebih besar dari end_date');
  }
  return value;
}

const dashboardSummaryQuerySchema = Joi.object({
  start_date: Joi.string().custom(validateCalendarDate).optional(),
  end_date: Joi.string().custom(validateCalendarDate).optional(),
}).custom(validateDateRange);

const dashboardAnalyticsQuerySchema = Joi.object({
  start_date: Joi.string().custom(validateCalendarDate).optional(),
  end_date: Joi.string().custom(validateCalendarDate).optional(),
  ingredient_id: Joi.string().uuid().optional(),
}).custom(validateDateRange);

module.exports = {
  dashboardSummaryQuerySchema,
  dashboardAnalyticsQuerySchema,
};