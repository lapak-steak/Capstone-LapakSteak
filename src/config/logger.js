const pino = require('pino');
const env = require('./env');

const logger = pino({
  level: env.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-internal-api-key"]',
      'req.body.password',
      'req.body.token',
      'req.body.refresh_token',
      'res.headers["set-cookie"]',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'lapak-steak-backend',
    env: env.nodeEnv,
  },
});

module.exports = logger;
