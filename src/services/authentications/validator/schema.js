const Joi = require('joi');

const loginSchema = Joi.object({
  username: Joi.string().trim().min(3).max(50).required(),
  password: Joi.string().min(8).max(128).required(),
});

const refreshTokenSchema = Joi.object({
  refresh_token: Joi.string().trim().min(10).max(512).required(),
});

module.exports = {
  loginSchema,
  refreshTokenSchema,
};