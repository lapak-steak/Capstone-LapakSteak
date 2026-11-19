const env = require('./config/env');
const logger = require('./config/logger');
const { closeDatabase } = require('./config/database');
const { createApp } = require('./app');

const app = createApp();
const server = app.listen(env.port, () => {
  logger.info({ port: env.port, env: env.nodeEnv }, 'HTTP server listening');
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async (err) => {
    if (err) {
      logger.error({ err }, 'Error while closing HTTP server');
      process.exit(1);
    }

    try {
      await closeDatabase();
      logger.info('Graceful shutdown completed');
      process.exit(0);
    } catch (dbErr) {
      logger.error({ err: dbErr }, 'Error while closing database pool');
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));