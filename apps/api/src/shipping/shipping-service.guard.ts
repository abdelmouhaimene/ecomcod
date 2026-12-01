import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { SHIPPING_KEY_HEADER, ShippingClient } from './shipping.client.js';

function safeEqual(a: string, b: string): boolean {
    return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

/** Only the shipping service, which holds the shared key, may call internal routes. */
@Injectable()
export class ShippingServiceGuard implements CanActivate {
    constructor(private readonly shipping: ShippingClient) { }

    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<Request>();
        const provided = request.headers[SHIPPING_KEY_HEADER];
        const expected = this.shipping.apiKeyValue;
        if (!expected || typeof provided !== 'string' || !safeEqual(provided, expected)) {
            throw new UnauthorizedException();
        }
        return true;
    }
}
