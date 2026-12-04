import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizePhone, RateLimitGuard, type RateLimitRule } from './rate-limit.js';

/** In-memory stand-in for the Redis INCR + EXPIRE script. */
function fakeRedis() {
  const counts = new Map<string, number>();
  return {
    counts,
    eval: vi.fn(async (_script: string, _keys: number, key: string, windowS: string) => {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return [count, Number(windowS)];
    }),
  };
}

function context(rules: RateLimitRule[] | undefined, request: Record<string, unknown>) {
  const setHeader = vi.fn();
  const handler = function create() {};
  class OrdersController {}
  const reflector = {
    getAllAndOverride: (key: string) => (key === 'rate-limit:rules' ? rules : undefined),
  } as unknown as Reflector;
  const ctx = {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => OrdersController,
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', path: '/v1/orders', ip: '1.2.3.4', body: {}, ...request }),
      getResponse: () => ({ setHeader }),
    }),
  } as unknown as ExecutionContext;
  return { ctx, reflector, setHeader };
}

describe('RateLimitGuard', () => {
  it('lets requests through up to the limit, then answers 429 with Retry-After', async () => {
    const redis = fakeRedis();
    const { ctx, reflector, setHeader } = context([{ limit: 2, windowS: 600 }], {});
    const guard = new RateLimitGuard(reflector, redis as never);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    const error = await guard.canActivate(ctx).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '600');
  });

  it('counts one phone number together whatever its format', async () => {
    const redis = fakeRedis();
    const rule: RateLimitRule = { limit: 1, windowS: 86400, by: 'customerPhone', normalize: normalizePhone };
    const first = context([rule], { ip: '1.1.1.1', body: { customerPhone: '0555 12 34 56' } });
    const second = context([rule], { ip: '2.2.2.2', body: { customerPhone: '+213555123456' } });
    const guard = new RateLimitGuard(first.reflector, redis as never);

    await expect(guard.canActivate(first.ctx)).resolves.toBe(true);
    await expect(guard.canActivate(second.ctx)).rejects.toBeInstanceOf(HttpException);
  });

  it('leaves dashboard routes without their own rules alone', async () => {
    const redis = fakeRedis();
    const { ctx, reflector } = context(undefined, { path: '/v1/admin/orders' });
    const guard = new RateLimitGuard(reflector, redis as never);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('lets the request through when Redis is down', async () => {
    const redis = { eval: vi.fn(async () => Promise.reject(new Error('ECONNREFUSED'))) };
    const { ctx, reflector } = context([{ limit: 1, windowS: 60 }], {});
    const guard = new RateLimitGuard(reflector, redis as never);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });
});
