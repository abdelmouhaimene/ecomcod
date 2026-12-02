import Joi from 'joi';

export const configValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3002),

  DATABASE_HOST: Joi.string().required(),
  DATABASE_PORT: Joi.number().default(5432),
  DATABASE_USER: Joi.string().required(),
  DATABASE_PASSWORD: Joi.string().required(),
  DATABASE_NAME: Joi.string().required(),

  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),

  OTP_SECRET: Joi.string().min(16).required(),

  SESSION_TTL_S: Joi.number().integer().min(60).default(2592000),
  SESSION_SHORT_TTL_S: Joi.number().integer().min(60).default(86400),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000,http://localhost:3001'),

  // Bootstrap credentials for the single system admin. Override in real deployments.
  ADMIN_USERNAME: Joi.string().min(3).max(50).default('admin'),
  ADMIN_PASSWORD: Joi.string().min(1).max(128).default('admin'),

  // Optional: Google login is disabled when these are empty.
  GOOGLE_CLIENT_ID: Joi.string().allow('').optional(),
  GOOGLE_CLIENT_SECRET: Joi.string().allow('').optional(),
  GOOGLE_CALLBACK_URL: Joi.string().uri().allow('').optional(),
  FRONTEND_URL: Joi.string().uri().default('http://localhost:3000'),

  // Internal shipping service (apps/shipping). Shipping features answer 503
  // while the key is empty; it must equal the shipping INTERNAL_API_KEY.
  SHIPPING_URL: Joi.string().uri().default('http://localhost:3003/v1'),
  SHIPPING_INTERNAL_API_KEY: Joi.string().allow('').default(''),

  // 32-byte key (64 hex chars or base64) encrypting ad platform tokens at rest.
  // Server-side ad events cannot be configured while it is empty.
  SECRETS_ENCRYPTION_KEY: Joi.string().allow('').default(''),
  // How often queued ad events are delivered; 0 turns delivery off.
  TRACKING_DISPATCH_INTERVAL_S: Joi.number().min(0).default(5),
}).unknown(true);
