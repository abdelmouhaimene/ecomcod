import Joi from 'joi';

const inProduction = (production: Joi.Schema, otherwise: Joi.Schema) =>
  // oxlint-disable-next-line unicorn/no-thenable -- Joi's own when() option
  Joi.when('NODE_ENV', { is: 'production', then: production, otherwise });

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

  OTP_SECRET: inProduction(
    Joi.string().min(32).invalid('replace-with-a-long-random-string').required(),
    Joi.string().min(16).required(),
  ),

  SESSION_TTL_S: Joi.number().integer().min(60).default(2592000),
  SESSION_SHORT_TTL_S: Joi.number().integer().min(60).default(86400),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000,http://localhost:3001'),

  // Bootstrap credentials for the single system admin. admin / admin is only
  // accepted outside production; production needs a real password.
  ADMIN_USERNAME: Joi.string().min(3).max(50).default('admin'),
  ADMIN_PASSWORD: inProduction(
    Joi.string()
      .min(12)
      .max(128)
      .invalid('admin', 'password', 'changeme', 'admin123456789')
      .required()
      .messages({
        'any.required': 'ADMIN_PASSWORD must be set in production.',
        'string.min': 'ADMIN_PASSWORD must have at least 12 characters in production.',
        'any.invalid': 'ADMIN_PASSWORD is too easy to guess.',
      }),
    Joi.string().min(1).max(128).default('admin'),
  ),

  // Number of reverse proxies in front of the API (Caddy in docker-compose).
  // Needed to read the visitor IP for rate limits; 0 when exposed directly.
  TRUST_PROXY: Joi.number().integer().min(0).default(0),

  // SMTP server for signup codes and password reset. In development the code
  // is written to the log when it is empty.
  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().integer().default(587),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASSWORD: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().allow('').default(''),

  // Optional: Google login is disabled when these are empty.
  GOOGLE_CLIENT_ID: Joi.string().allow('').optional(),
  GOOGLE_CLIENT_SECRET: Joi.string().allow('').optional(),
  GOOGLE_CALLBACK_URL: Joi.string().uri().allow('').optional(),
  FRONTEND_URL: Joi.string().uri().default('http://localhost:3000'),

  // Internal shipping service (apps/shipping). Shipping features answer 503
  // while the key is empty; it must equal the shipping INTERNAL_API_KEY.
  SHIPPING_URL: Joi.string().uri().default('http://localhost:3003/v1'),
  SHIPPING_INTERNAL_API_KEY: inProduction(
    Joi.string().min(32).required().messages({
      'any.required': 'SHIPPING_INTERNAL_API_KEY must be set in production.',
      'string.min': 'SHIPPING_INTERNAL_API_KEY must have at least 32 characters.',
    }),
    Joi.string().allow('').default(''),
  ),

  // 32-byte key (64 hex chars or base64) encrypting ad platform tokens at rest.
  // Server-side ad events cannot be configured while it is empty.
  SECRETS_ENCRYPTION_KEY: Joi.string().allow('').default(''),
  // How often queued ad events are delivered; 0 turns delivery off.
  TRACKING_DISPATCH_INTERVAL_S: Joi.number().min(0).default(5),
}).unknown(true);
