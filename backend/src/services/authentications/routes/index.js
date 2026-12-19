const express = require('express');
const { validate } = require('../../../middlewares/validate');
const { createLoginRateLimiter } = require('../../../middlewares/rateLimiter');
const { loginSchema, refreshTokenSchema } = require('../validator/schema');
const { createAuthenticationController } = require('../controller/authenticationController');

function createAuthenticationRouter({ repository, loginRateLimiter } = {}) {
  const router = express.Router();
  const controller = createAuthenticationController({ repository });
  const rateLimiter = loginRateLimiter || createLoginRateLimiter();

  router.post('/authentications', rateLimiter, validate(loginSchema), controller.login);
  router.put('/authentications', validate(refreshTokenSchema), controller.refresh);
  router.delete('/authentications', validate(refreshTokenSchema), controller.logout);

  return router;
}

module.exports = {
  createAuthenticationRouter,
};