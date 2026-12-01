const path = require('node:path');
const dotenv = require('dotenv');
const Joi = require('joi');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),
  TRUST_PROXY: Joi.boolean().truthy('1').falsy('0').default(false),
  BUSINESS_TIMEZONE: Joi.string().default('Asia/Makassar'),
  LOG_TIMEZONE: Joi.string().default('Asia/Jakarta'),
  CORS_ORIGINS: Joi.string().default('http://localhost:5173'),
  DATABASE_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).allow('').optional(),
  DIRECT_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).allow('').optional(),
  JWT_ACCESS_SECRET: Joi.string().allow('').optional(),
  JWT_REFRESH_SECRET: Joi.string().allow('').optional(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().min(60).max(86400).default(1800),
  JWT_REFRESH_TTL_DAYS: Joi.number().integer().min(1).max(30).default(7),
  INTERNAL_API_KEY: Joi.string().allow('').optional(),
  AI_SERVICE_URL: Joi.string().uri().allow('').optional(),
  AI_TIMEOUT_MS: Joi.number().integer().min(1000).default(25000),
  SUPABASE_URL: Joi.string().uri().allow('').optional(),
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().allow('').optional(),
  SUPABASE_STORAGE_BUCKET: Joi.string().default('receipts'),
}).unknown(true);

const { value, error } = schema.validate(process.env, {
  abortEarly: false,
  convert: true,
});

if (error) {
  throw new Error(`Invalid environment configuration: ${error.message}`);
}

const env = Object.freeze({
  nodeEnv: value.NODE_ENV,
  port: value.PORT,
  logLevel: value.LOG_LEVEL,
  trustProxy: value.TRUST_PROXY,
  businessTimezone: value.BUSINESS_TIMEZONE,
  logTimezone: value.LOG_TIMEZONE,
  corsOrigins: value.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  databaseUrl: value.DATABASE_URL || '',
  directUrl: value.DIRECT_URL || '',
  jwtAccessSecret: value.JWT_ACCESS_SECRET || '',
  jwtRefreshSecret: value.JWT_REFRESH_SECRET || '',
  jwtAccessTtlSeconds: value.JWT_ACCESS_TTL_SECONDS,
  jwtRefreshTtlDays: value.JWT_REFRESH_TTL_DAYS,
  internalApiKey: value.INTERNAL_API_KEY || '',
  aiServiceUrl: value.AI_SERVICE_URL || '',
  aiTimeoutMs: value.AI_TIMEOUT_MS,
  supabaseUrl: value.SUPABASE_URL || '',
  supabaseServiceRoleKey: value.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseStorageBucket: value.SUPABASE_STORAGE_BUCKET,
  isProduction: value.NODE_ENV === 'production',
  isTest: value.NODE_ENV === 'test',
});

module.exports = env;