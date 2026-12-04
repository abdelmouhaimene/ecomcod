import { configValidationSchema } from './config.validation.js';

const base = {
  DATABASE_HOST: 'db',
  DATABASE_USER: 'u',
  DATABASE_PASSWORD: 'p',
  DATABASE_NAME: 'n',
  REDIS_HOST: 'r',
  OTP_SECRET: 'a'.repeat(40),
};
const production = { ...base, NODE_ENV: 'production', SHIPPING_INTERNAL_API_KEY: 'k'.repeat(40) };

describe('config validation', () => {
  it('keeps admin / admin for local development', () => {
    const { error, value } = configValidationSchema.validate(base);
    expect(error).toBeUndefined();
    expect(value.ADMIN_PASSWORD).toBe('admin');
  });

  it('refuses to start production without a strong admin password', () => {
    expect(configValidationSchema.validate(production).error?.message).toContain('ADMIN_PASSWORD must be set');
    expect(configValidationSchema.validate({ ...production, ADMIN_PASSWORD: 'admin' }).error).toBeDefined();
    expect(configValidationSchema.validate({ ...production, ADMIN_PASSWORD: 'short' }).error).toBeDefined();
    expect(configValidationSchema.validate({ ...production, ADMIN_PASSWORD: 'a-long-real-password' }).error).toBeUndefined();
  });

  it('refuses production without the shipping service key', () => {
    const { SHIPPING_INTERNAL_API_KEY: _omit, ...withoutKey } = production;
    const result = configValidationSchema.validate({ ...withoutKey, ADMIN_PASSWORD: 'a-long-real-password' });
    expect(result.error?.message).toContain('SHIPPING_INTERNAL_API_KEY');
  });
});
