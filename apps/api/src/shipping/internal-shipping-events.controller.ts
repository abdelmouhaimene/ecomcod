import {
    Body,
    CanActivate,
    Controller,
    ExecutionContext,
    HttpCode,
    Injectable,
    Logger,
    Post,
    UnauthorizedException,
    UseGuards,
} from '@nestjs/common';
import type { ShipmentStatusEvent } from '@repo/types';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { SHIPPING_KEY_HEADER, ShippingClient } from './shipping.client.js';

function safeEqual(a: string, b: string): boolean {
    return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

/** Only the shipping service, which holds the shared key, may call this. */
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

/**
 * Receives shipment status changes from the shipping service (which gets them
 * from carrier webhooks or polling).
 *
 * Ready for the order-status work: today the event is only logged. When
 * order statuses exist, map `event.status` to the order here.
 */
@Controller({ path: 'internal/shipping', version: '1' })
@UseGuards(ShippingServiceGuard)
export class InternalShippingEventsController {
    private readonly logger = new Logger(InternalShippingEventsController.name);

    @Post('events')
    @HttpCode(200)
    receive(@Body() event: ShipmentStatusEvent): { received: true } {
        this.logger.log(
            `Shipment ${event.trackingNumber ?? event.shipmentId} of order ${event.orderNumber}: ` +
            `${event.status} (${event.rawStatus}) via ${event.carrierCode}`,
        );
        // TODO(order statuses): update the order linked to `event.orderId`.
        return { received: true };
    }
}
