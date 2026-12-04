import { Body, Controller, HttpCode, Logger, Post, UseGuards } from '@nestjs/common';
import type { ShipmentStatusEvent } from '@repo/types';
import { SkipRateLimit } from '../common/rate-limit.js';
import { ShippingServiceGuard } from '../shipping/shipping-service.guard.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';

/**
 * Receives shipment status and payment changes from the shipping service
 * (carrier webhooks or polling) and moves the order along.
 */
@Controller({ path: 'internal/shipping', version: '1' })
@UseGuards(ShippingServiceGuard)
@SkipRateLimit()
export class InternalShippingEventsController {
    private readonly logger = new Logger(InternalShippingEventsController.name);

    constructor(private readonly lifecycle: OrderLifecycleService) { }

    @Post('events')
    @HttpCode(200)
    async receive(@Body() event: ShipmentStatusEvent): Promise<{ received: true }> {
        this.logger.log(
            `Shipment ${event.trackingNumber ?? event.shipmentId} of order ${event.orderNumber}: ` +
            `${event.status} (${event.rawStatus}), payment ${event.paymentStatus}`,
        );
        await this.lifecycle.applyShipmentEvent(event);
        return { received: true };
    }
}
