const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const env = require('./config/env');
const { AuthorizationError } = require('./exceptions');
const requestLogger = require('./middlewares/requestLogger');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');
const { createHealthRouter } = require('./routes/health');
const { createDocsRouter } = require('./routes/docs');

function createCorsOptions() {
  const allowedOrigins = new Set(env.corsOrigins);

  return {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(
        new AuthorizationError('Origin not allowed by CORS', {
          code: 'CORS_NOT_ALLOWED',
        }),
      );
    },
    credentials: true,
    optionsSuccessStatus: 204,
  };
}

function createApp({ checkDb, checkAi } = {}) {
  const app = express();

  app.disable('x-powered-by');
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(cors(createCorsOptions()));
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  app.use('/', createHealthRouter({ checkDb, checkAi }));
  app.use('/api/v1', createDocsRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };