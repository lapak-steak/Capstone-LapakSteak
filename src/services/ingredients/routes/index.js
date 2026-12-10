const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { requireIdempotencyKey } = require('../../../middlewares/idempotency');
const { validate } = require('../../../middlewares/validate');
const {
  ingredientIdParamSchema,
  listIngredientsQuerySchema,
  ingredientBodySchema,
} = require('../validator/schema');
const { createIngredientController } = require('../controller/ingredientController');

function createIngredientRouter({
  repository,
  authenticateMiddleware = authenticate,
  idempotencyMiddleware = requireIdempotencyKey,
} = {}) {
  const router = express.Router();
  const controller = createIngredientController({ repository });

  router.get(
    '/ingredients',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(listIngredientsQuerySchema, 'query'),
    controller.listIngredients,
  );

  router.post(
    '/ingredients',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(ingredientBodySchema, 'body'),
    idempotencyMiddleware,
    controller.createIngredient,
  );

  router.get(
    '/ingredients/:id',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(ingredientIdParamSchema, 'params'),
    controller.getIngredientById,
  );

  router.put(
    '/ingredients/:id',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(ingredientIdParamSchema, 'params'),
    validate(ingredientBodySchema, 'body'),
    controller.updateIngredient,
  );

  router.delete(
    '/ingredients/:id',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(ingredientIdParamSchema, 'params'),
    controller.deleteIngredient,
  );

  return router;
}

module.exports = {
  createIngredientRouter,
};