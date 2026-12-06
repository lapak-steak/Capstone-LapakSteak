const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { createAiRateLimiter } = require('../../../middlewares/rateLimiter');
const { validate } = require('../../../middlewares/validate');
const {
  predictBodySchema,
  latestPredictQuerySchema,
  xaiRecapBodySchema,
  listAiHistoryQuerySchema,
  jobIdParamSchema,
} = require('../validator/schema');
const { createAiController } = require('../controller/aiController');

function createAiRouter({
  repository,
  aiClient,
  authenticateMiddleware = authenticate,
  aiRateLimiter = createAiRateLimiter(),
  scheduleDays,
  cooldownMinutes,
  nowFn,
} = {}) {
  const router = express.Router();
  const controller = createAiController({
    repository,
    aiClient,
    scheduleDays,
    cooldownMinutes,
    nowFn,
  });

  router.post(
    '/ai/predict',
    authenticateMiddleware,
    authorize('owner'),
    aiRateLimiter,
    validate(predictBodySchema, 'body'),
    controller.predict,
  );

  router.get(
    '/ai/predict/latest',
    authenticateMiddleware,
    authorize('owner'),
    aiRateLimiter,
    validate(latestPredictQuerySchema, 'query'),
    controller.getLatestPrediction,
  );

  router.post(
    '/ai/xai-recap',
    authenticateMiddleware,
    authorize('owner'),
    aiRateLimiter,
    validate(xaiRecapBodySchema, 'body'),
    controller.xaiRecap,
  );

  router.get(
    '/ai/history',
    authenticateMiddleware,
    authorize('owner'),
    validate(listAiHistoryQuerySchema, 'query'),
    controller.listHistory,
  );

  router.get(
    '/jobs/:job_id',
    authenticateMiddleware,
    authorize('owner'),
    validate(jobIdParamSchema, 'params'),
    controller.getJobById,
  );

  return router;
}

module.exports = {
  createAiRouter,
};