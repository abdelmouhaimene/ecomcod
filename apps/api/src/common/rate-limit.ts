import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module.js';

/**
 * One limit: at most `limit` requests per `windowS` seconds, counted per
 * visitor IP, or per value of a body field (an email, a phone number) so an
 * attacker changing IP still hits the limit for one account.
 */
export interface RateLimitRule {
  limit: number;
  windowS: number;
  /** Body field to count by instead of the IP. Requests without it are not counted. */
  by?: string;
  /** Normalizes the body value; defaults to trim + lower case. */
  normalize?: (value: string) => string;
}

const RULES_KEY = 'rate-limit:rules';
const SKIP_KEY = 'rate-limit:skip';

/** Applies these limits instead of the default one. */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RULES_KEY, rules);

/** No limit at all (health checks, calls from the shipping service). */
export const SkipRateLimit = () => SetMetadata(SKIP_KEY, true);

/** Every route without its own rules: generous, only stops floods. */
export const DEFAULT_RATE_LIMIT: RateLimitRule = { limit: 300, windowS: 60 };

/** Keeps only the digits so "0555 12 34 56" and "+213555123456" count together. */
export const normalizePhone = (value: string): string => {
  const digits = value.replace(/\D/g, '');
  return digits.startsWith('213') ? `0${digits.slice(3)}` : digits;
};

// Counts and starts the window on the first hit, atomically.
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const custom = this.reflector.getAllAndOverride<RateLimitRule[]>(RULES_KEY, targets);
    // Dashboard routes are behind the admin session; only floods matter there
    // and the office shares one IP, so they keep no default limit.
    if (!custom && request.path.includes('/admin/')) return true;
    const rules = custom ?? [DEFAULT_RATE_LIMIT];
    const route = `${request.method}:${context.getClass().name}.${context.getHandler().name}`;

    for (const rule of rules) {
      const subject = this.subject(request, rule);
      if (!subject) continue;
      const key = `ratelimit:${route}:${rule.by ?? 'ip'}:${rule.windowS}:${subject}`;
      let count: number;
      let ttl: number;
      try {
        [count, ttl] = (await this.redis.eval(HIT_SCRIPT, 1, key, String(rule.windowS))) as [number, number];
      } catch (error) {
        // Redis down: let the request through rather than take the store offline.
        this.logger.warn(`Rate limit skipped: ${(error as Error).message}`);
        return true;
      }
      if (count > rule.limit) {
        const retryAfter = Math.max(ttl, 1);
        context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
        throw new HttpException(
          `Too many attempts. Please try again in ${humanDelay(retryAfter)}.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    return true;
  }

  private subject(request: Request, rule: RateLimitRule): string | null {
    if (!rule.by) return request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const raw: unknown = (request.body as Record<string, unknown> | undefined)?.[rule.by];
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const value = (rule.normalize ?? ((v: string) => v.trim().toLowerCase()))(raw);
    return value ? value.slice(0, 200) : null;
  }
}

function humanDelay(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes > 1 ? 's' : ''}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours > 1 ? 's' : ''}`;
}
