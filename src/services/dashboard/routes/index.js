const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { validate } = require('../../../middlewares/validate');
const {
  dashboardSummaryQuerySchema,
  dashboardAnalyticsQuerySchema,
} = require('../validator/schema');
const { createDashboardController } = require('../controller/dashboardController');

function createDashboardRouter({ repository, authenticateMiddleware = authenticate } = {}) {
  const router = express.Router();
  const controller = createDashboardController({ repository });

  router.get(
    '/dashboard/summary',
    authenticateMiddleware,
    authorize('owner'),
    validate(dashboardSummaryQuerySchema, 'query'),
    controller.getSummary,
  );

  router.get(
    '/dashboard/analytics',
    authenticateMiddleware,
    authorize('owner'),
    validate(dashboardAnalyticsQuerySchema, 'query'),
    controller.getAnalytics,
  );

  return router;
}

module.exports = {
  createDashboardRouter,
};