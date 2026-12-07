const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { requireIdempotencyKey } = require('../../../middlewares/idempotency');
const { validate } = require('../../../middlewares/validate');
const {
  listCashierTransactionsQuerySchema,
  createCashierTransactionBodySchema,
} = require('../validator/schema');
const { createCashierController } = require('../controller/cashierController');

function createCashierRouter({
  repository,
  authenticateMiddleware = authenticate,
  idempotencyMiddleware = requireIdempotencyKey,
} = {}) {
  const router = express.Router();
  const controller = createCashierController({ repository });

  router.get(
    '/cashier/transactions',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(listCashierTransactionsQuerySchema, 'query'),
    controller.listTransactions,
  );

  router.post(
    '/cashier/transactions',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(createCashierTransactionBodySchema, 'body'),
    idempotencyMiddleware,
    controller.createTransaction,
  );

  return router;
}

module.exports = {
  createCashierRouter,
};
