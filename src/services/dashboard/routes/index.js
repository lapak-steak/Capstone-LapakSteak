const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { validate } = require('../../../middlewares/validate');
const {
  dashboardSummaryQuerySchema,
  dashboardAnalyticsQuerySchema,
} = require('../validator/schema');
const { createDashboardController } = require('../controller/dashboardController');

function createDashboardRouter({
  repository,
  authenticateMiddleware = authenticate,
  checkStreamlit,
  streamlitBaseUrl,
  dsTokenSecret,
  dsTokenTtlSeconds,
} = {}) {
  const router = express.Router();
  const controller = createDashboardController({
    repository,
    checkStreamlit,
    streamlitBaseUrl,
    dsTokenSecret,
    dsTokenTtlSeconds,
  });

  router.get(
    '/dashboard/summary',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(dashboardSummaryQuerySchema, 'query'),
    controller.getSummary,
  );

  router.get(
    '/dashboard/analytics',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(dashboardAnalyticsQuerySchema, 'query'),
    controller.getAnalytics,
  );

  router.get(
    '/dashboard/ds-token',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    controller.getDsToken,
  );

  return router;
}

module.exports = {
  createDashboardRouter,
};