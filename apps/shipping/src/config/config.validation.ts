import Joi from 'joi';

export const configValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3003),

  DATABASE_HOST: Joi.string().required(),
  DATABASE_PORT: Joi.number().default(5432),
  DATABASE_USER: Joi.string().required(),
  DATABASE_PASSWORD: Joi.string().required(),
  DATABASE_NAME: Joi.string().required(),

  // Shared secret the API sends in `x-internal-api-key`. Every route except
  // webhooks and health requires it: this service is never called by browsers.
  INTERNAL_API_KEY: Joi.string().min(32).required(),

  // 32-byte key (64 hex chars or base64) used to encrypt carrier credentials.
  // Changing it makes every saved credential unreadable.
  CREDENTIALS_ENCRYPTION_KEY: Joi.string().required(),

  // Public origin carriers can reach, used to build webhook URLs.
  PUBLIC_BASE_URL: Joi.string().uri().default('http://localhost:3003'),

  // Timeout for every carrier HTTP call.
  CARRIER_HTTP_TIMEOUT_MS: Joi.number().integer().min(1000).default(15000),

  // Where shipment status changes are POSTed (the API). Empty disables it.
  API_EVENTS_URL: Joi.string().uri().allow('').default(''),

  // Polling for carriers without webhooks (Ecotrack). 0 disables it.
  TRACKING_POLL_INTERVAL_MINUTES: Joi.number().integer().min(0).default(30),
}).unknown(true);
