const express = require('express');
const { createDocsRouter } = require('./docs');
const { createAuthenticationRouter } = require('../services/authentications/routes');
const { createUserRouter } = require('../services/users/routes');
const { createIngredientRouter } = require('../services/ingredients/routes');
const { createStockRouter } = require('../services/stocks/routes');
const { createDashboardRouter } = require('../services/dashboard/routes');
const { createAiRouter } = require('../services/ai/routes');

function createApiV1Router({
  authenticationRepository,
  userRepository,
  ingredientRepository,
  stockRepository,
  dashboardRepository,
  aiRepository,
  aiClient,
  authenticateMiddleware,
  idempotencyMiddleware,
  loginRateLimiter,
  aiRateLimiter,
  aiScheduleDays,
  aiCooldownMinutes,
  aiNowFn,
  checkStreamlit,
  streamlitBaseUrl,
  dsTokenSecret,
  dsTokenTtlSeconds,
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
  router.use(
    createIngredientRouter({
      repository: ingredientRepository,
      authenticateMiddleware,
      idempotencyMiddleware,
    }),
  );
  router.use(
    createStockRouter({
      repository: stockRepository,
      authenticateMiddleware,
      idempotencyMiddleware,
    }),
  );
  router.use(
    createDashboardRouter({
      repository: dashboardRepository,
      authenticateMiddleware,
      checkStreamlit,
      streamlitBaseUrl,
      dsTokenSecret,
      dsTokenTtlSeconds,
    }),
  );
  router.use(
    createAiRouter({
      repository: aiRepository,
      aiClient,
      authenticateMiddleware,
      aiRateLimiter,
      scheduleDays: aiScheduleDays,
      cooldownMinutes: aiCooldownMinutes,
      nowFn: aiNowFn,
    }),
  );

  return router;
}

module.exports = {
  createApiV1Router,
};