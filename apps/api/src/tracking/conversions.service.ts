import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TrackingAttribution, TrackingEventName } from '@repo/types';
import type { EntityManager, Repository } from 'typeorm';
import type { OrderItem } from '../orders/entities/order-item.entity.js';
import type { Order } from '../orders/entities/order.entity.js';
import { orderEventId, type ConversionEvent, type ConversionUser } from './conversion-event.js';
import type { TrackingBrowserEventDto } from './dto/tracking.dto.js';
import { TrackingEvent } from './entities/tracking-event.entity.js';
import { orderEventsFor, relaysBrowserEvent } from './pixel-rules.js';
import { phoneDigits } from './platforms/normalize.js';
import { STORE_CURRENCY, TrackingPixelsService } from './tracking-pixels.service.js';

/** Attribution saved on the order at checkout, plus what only the server sees. */
export interface OrderAttribution extends TrackingAttribution {
    ip?: string | null;
    userAgent?: string | null;
}

export interface RequestContext {
    ip: string | null;
    userAgent: string | null;
    userId: string | null;
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** Conversion value: goods after discounts, without delivery (what ad ROAS should measure). */
export function orderValue(order: Pick<Order, 'subtotal' | 'discount'>): number {
    return roundMoney(Math.max(0, order.subtotal - order.discount));
}

export function orderConversion(
    order: Order,
    items: Pick<OrderItem, 'productId' | 'productName' | 'quantity' | 'unitPrice'>[],
    name: TrackingEventName,
): ConversionEvent {
    const attribution = (order.attribution ?? {}) as OrderAttribution;
    // One line per product, free units included (price is the paid average).
    const byProduct = new Map<string, { name: string; quantity: number; total: number }>();
    for (const item of items) {
        const line = byProduct.get(item.productId) ?? { name: item.productName, quantity: 0, total: 0 };
        line.quantity += item.quantity;
        line.total += item.quantity * item.unitPrice;
        byProduct.set(item.productId, line);
    }
    const user: ConversionUser = {
        phone: order.customerPhone,
        email: order.customerEmail,
        firstName: order.customerFirstName,
        lastName: order.customerLastName,
        city: order.communeName,
        state: order.wilayaName,
        country: 'dz',
        externalId: order.userId ?? phoneDigits(order.customerPhone),
        ip: attribution.ip ?? null,
        userAgent: attribution.userAgent ?? null,
        fbp: attribution.fbp ?? null,
        fbc: attribution.fbc ?? null,
        ttp: attribution.ttp ?? null,
        ttclid: attribution.ttclid ?? null,
        gclid: attribution.gclid ?? null,
        gaClientId: attribution.gaClientId ?? null,
    };
    return {
        name,
        eventId: orderEventId(name === 'Lead' ? 'Lead' : 'Purchase', order.id),
        eventTime: Math.floor(Date.now() / 1000),
        sourceUrl: attribution.sourceUrl ?? null,
        referrer: attribution.referrer ?? null,
        user,
        currency: STORE_CURRENCY,
        value: orderValue(order),
        orderId: order.orderNumber,
        contents: [...byProduct.entries()].map(([id, line]) => ({
            id,
            name: line.name,
            quantity: line.quantity,
            price: line.quantity > 0 ? roundMoney(line.total / line.quantity) : 0,
        })),
    };
}

/**
 * Turns store moments into outbox rows. Order events are written inside the
 * caller's transaction, so a rolled-back confirmation never reports a sale
 * and a committed one always does. Tracking problems never break an order.
 */
@Injectable()
export class ConversionsService {
    private readonly logger = new Logger(ConversionsService.name);

    constructor(
        @InjectRepository(TrackingEvent) private readonly events: Repository<TrackingEvent>,
        private readonly pixels: TrackingPixelsService,
    ) { }

    async onOrderPlaced(manager: EntityManager, order: Order, items: OrderItem[]): Promise<void> {
        await this.enqueueForOrder(manager, order, items, 'PLACED');
    }

    async onOrderStatus(manager: EntityManager, order: Order, status: string): Promise<void> {
        if (status !== 'CONFIRMED' && status !== 'DELIVERED') return;
        if (order.source !== 'WEB') return;
        const items = order.items ?? (await manager.find<OrderItem>('OrderItem', { where: { orderId: order.id } }));
        await this.enqueueForOrder(manager, order, items, status);
    }

    async onBrowserEvent(dto: TrackingBrowserEventDto, context: RequestContext): Promise<number> {
        const pixels = (await this.pixels.serverReadyPixels()).filter((pixel) => relaysBrowserEvent(pixel, dto.name));
        if (pixels.length === 0) return 0;
        const attribution = dto.attribution ?? {};
        const event: ConversionEvent = {
            name: dto.name,
            eventId: dto.eventId,
            eventTime: Math.floor(Date.now() / 1000),
            sourceUrl: attribution.sourceUrl ?? null,
            referrer: attribution.referrer ?? null,
            user: {
                country: 'dz',
                externalId: context.userId,
                ip: context.ip,
                userAgent: context.userAgent,
                fbp: attribution.fbp ?? null,
                fbc: attribution.fbc ?? null,
                ttp: attribution.ttp ?? null,
                ttclid: attribution.ttclid ?? null,
                gclid: attribution.gclid ?? null,
                gaClientId: attribution.gaClientId ?? null,
            },
            currency: STORE_CURRENCY,
            value: dto.value ?? null,
            contents: dto.contents,
            searchString: dto.searchString ?? null,
        };
        await this.insert(
            this.events.manager,
            pixels.map((pixel) => this.row(pixel.id, pixel.platform, event, 'BROWSER', null, null)),
        );
        return pixels.length;
    }

    private async enqueueForOrder(
        manager: EntityManager,
        order: Order,
        items: OrderItem[],
        moment: 'PLACED' | 'CONFIRMED' | 'DELIVERED',
    ): Promise<void> {
        if (order.source !== 'WEB') return;
        try {
            const rows: Partial<TrackingEvent>[] = [];
            for (const pixel of await this.pixels.serverReadyPixels()) {
                for (const name of orderEventsFor(pixel, moment)) {
                    rows.push(
                        this.row(pixel.id, pixel.platform, orderConversion(order, items, name), 'ORDER', order.id, order.orderNumber),
                    );
                }
            }
            await this.insert(manager, rows);
        } catch (error) {
            // Never block the order for tracking. Duplicates cannot fail the
            // transaction: the insert uses ON CONFLICT DO NOTHING.
            this.logger.error(`Could not queue ad events for order ${order.orderNumber}: ${String(error)}`);
        }
    }

    private row(
        pixelId: string,
        platform: TrackingEvent['platform'],
        event: ConversionEvent,
        origin: TrackingEvent['origin'],
        orderId: string | null,
        orderNumber: string | null,
    ): Partial<TrackingEvent> {
        return {
            pixelId,
            platform,
            eventName: event.name,
            eventId: event.eventId,
            origin,
            orderId,
            orderNumber,
            payload: event,
            status: 'PENDING',
            attempts: 0,
            nextAttemptAt: new Date(),
        };
    }

    /** Idempotent: the same event for the same pixel is stored once. */
    private async insert(manager: EntityManager, rows: Partial<TrackingEvent>[]): Promise<void> {
        if (rows.length === 0) return;
        await manager
            .createQueryBuilder()
            .insert()
            .into(TrackingEvent)
            .values(rows)
            .orIgnore()
            .execute();
    }
}
