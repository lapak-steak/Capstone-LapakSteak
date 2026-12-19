const express = require('express');
const { authenticate, authorize } = require('../../../middlewares/auth');
const { requireIdempotencyKey } = require('../../../middlewares/idempotency');
const { createAiRateLimiter, createChatRateLimiter } = require('../../../middlewares/rateLimiter');
const { uploadReceiptMiddleware } = require('../../../middlewares/uploadReceipt');
const { validate } = require('../../../middlewares/validate');
const {
  predictBodySchema,
  latestPredictQuerySchema,
  xaiRecapBodySchema,
  xaiFinanceBodySchema,
  listAiHistoryQuerySchema,
  jobIdParamSchema,
  receiptIdParamSchema,
  confirmOcrBodySchema,
  chatBodySchema,
  sessionIdParamSchema,
} = require('../validator/schema');
const { createAiController } = require('../controller/aiController');

function bindReceiptMetaForIdempotency(req, _res, next) {
  if (req.receiptUpload) {
    req.body = {
      receipt_hash: req.receiptUpload.receiptHash,
      mime_type: req.receiptUpload.mimeType,
      file_size_bytes: req.receiptUpload.sizeBytes,
    };
  }
  return next();
}

function createAiRouter({
  repository,
  aiClient,
  authenticateMiddleware = authenticate,
  idempotencyMiddleware = requireIdempotencyKey,
  aiRateLimiter = createAiRateLimiter(),
  chatRateLimiter = createChatRateLimiter(),
  chatMaxConcurrentPerUser,
  chatMaxConcurrentGlobal,
  uploadMiddleware = uploadReceiptMiddleware,
  scheduleDays,
  cooldownMinutes,
  nowFn,
  scheduleOcrTask,
} = {}) {
  const router = express.Router();
  const controller = createAiController({
    repository,
    aiClient,
    scheduleDays,
    cooldownMinutes,
    maxConcurrentChatPerUser: chatMaxConcurrentPerUser,
    maxConcurrentChatGlobal: chatMaxConcurrentGlobal,
    nowFn,
    scheduleOcrTask,
  });

  router.post(
    '/ai/predict',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    aiRateLimiter,
    validate(predictBodySchema, 'body'),
    controller.predict,
  );

  router.get(
    '/ai/predict/latest',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    aiRateLimiter,
    validate(latestPredictQuerySchema, 'query'),
    controller.getLatestPrediction,
  );

  router.post(
    '/ai/xai-recap',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    aiRateLimiter,
    validate(xaiRecapBodySchema, 'body'),
    controller.xaiRecap,
  );

  router.post(
    '/ai/xai/finance',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    aiRateLimiter,
    validate(xaiFinanceBodySchema, 'body'),
    controller.xaiFinance,
  );

  router.get(
    '/ai/history',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(listAiHistoryQuerySchema, 'query'),
    controller.listHistory,
  );

  router.post(
    '/ai/ocr',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    aiRateLimiter,
    uploadMiddleware,
    bindReceiptMetaForIdempotency,
    idempotencyMiddleware,
    controller.uploadReceiptOcr,
  );

  router.post(
    '/ai/ocr/:receipt_id/confirm',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(receiptIdParamSchema, 'params'),
    validate(confirmOcrBodySchema, 'body'),
    idempotencyMiddleware,
    controller.confirmReceiptOcr,
  );

  router.get(
    '/jobs/:job_id',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(jobIdParamSchema, 'params'),
    controller.getJobById,
  );

  router.get(
    '/ai/chat/sessions',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    controller.listChatSessions,
  );

  router.get(
    '/ai/chat/sessions/:session_id/messages',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(sessionIdParamSchema, 'params'),
    controller.listChatMessages,
  );

  router.delete(
    '/ai/chat/sessions/:session_id',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    validate(sessionIdParamSchema, 'params'),
    controller.deleteChatSession,
  );

  router.post(
    '/ai/chat',
    authenticateMiddleware,
    authorize('owner', 'staff'),
    chatRateLimiter,
    validate(chatBodySchema, 'body'),
    controller.chat,
  );

  return router;
}

module.exports = {
  createAiRouter,
};
