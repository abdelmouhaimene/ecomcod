import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { safeEqual } from '../crypto/safe-equal.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

export const INTERNAL_API_KEY_HEADER = 'x-internal-api-key';

/**
 * The shipping service is internal: only the API calls it. Carrier webhooks
 * are the exception and carry their own per-account token instead.
 */
@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  private readonly apiKey: string;

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService,
  ) {
    this.apiKey = config.getOrThrow<string>('INTERNAL_API_KEY');
  }

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers[INTERNAL_API_KEY_HEADER];
    if (typeof provided !== 'string' || !safeEqual(provided, this.apiKey)) {
      throw new UnauthorizedException('Invalid internal API key');
    }
    return true;
  }
}
