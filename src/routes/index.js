const express = require('express');
const { createDocsRouter } = require('./docs');
const { createAuthenticationRouter } = require('../services/authentications/routes');
const { createUserRouter } = require('../services/users/routes');

function createApiV1Router({
  authenticationRepository,
  userRepository,
  authenticateMiddleware,
  loginRateLimiter,
} = {}) {
  const router = express.Router();

  router.use(createDocsRouter());
  router.use(
    createAuthenticationRouter({
      repository: authenticationRepository,
      loginRateLimiter,
    }),
  );
  router.use(
    createUserRouter({
      repository: userRepository,
      authenticateMiddleware,
    }),
  );

  return router;
}

module.exports = {
  createApiV1Router,
};