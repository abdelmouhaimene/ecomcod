import type { AdminOrder, OrderEventSummary, OrderPhoneHistory, OrderStockWarning, PublicOrder } from '@repo/types';
import type { OrderEvent } from './entities/order-event.entity.js';
import type { Order } from './entities/order.entity.js';

/** Who acted on an order; stored on each history line. */
export interface OrderActor {
    type: 'CUSTOMER' | 'ADMIN' | 'CARRIER' | 'SYSTEM';
    id: string | null;
    name: string | null;
}

export const SYSTEM_ACTOR: OrderActor = { type: 'SYSTEM', id: null, name: null };

/** What a customer may see about an order (no internal follow-up data). */
export function toPublicOrder(order: Order): PublicOrder<Date> {
    return {
        id: order.id,
        orderNumber: order.orderNumber,
        source: order.source,
        status: order.status,
        customerName: order.customerName ?? null,
        customerFirstName: order.customerFirstName ?? null,
        customerLastName: order.customerLastName ?? null,
        customerEmail: order.customerEmail ?? null,
        customerPhone: order.customerPhone ?? null,
        wilayaCode: order.wilayaCode ?? null,
        wilayaName: order.wilayaName ?? null,
        communeCode: order.communeCode ?? null,
        communeName: order.communeName ?? null,
        notes: order.notes ?? null,
        subtotal: order.subtotal,
        discount: order.discount,
        shippingCost: order.shippingCost,
        taxAmount: order.taxAmount,
        total: order.total,
        freeShipping: order.freeShipping,
        shippingCarrierCode: order.shippingCarrierCode ?? null,
        shippingCarrierName: order.shippingCarrierName ?? null,
        deliveryType: order.deliveryType ?? null,
        stopDeskId: order.stopDeskId ?? null,
        stopDeskName: order.stopDeskName ?? null,
        paymentStatus: order.paymentStatus ?? 'UNPAID',
        trackingNumber: order.trackingNumber ?? null,
        shipmentStatus: order.shipmentStatus ?? null,
        confirmedAt: order.confirmedAt ?? null,
        shippedAt: order.shippedAt ?? null,
        deliveredAt: order.deliveredAt ?? null,
        returnedAt: order.returnedAt ?? null,
        cancelledAt: order.cancelledAt ?? null,
        items: [...(order.items ?? [])]
            .sort(
                (a, b) =>
                    a.createdAt.getTime() - b.createdAt.getTime() || (a.id ?? '').localeCompare(b.id ?? ''),
            )
            .map((item) => ({
                id: item.id,
                skuId: item.skuId,
                productId: item.productId,
                sku: item.sku,
                productName: item.productName,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                lineTotal: item.lineTotal,
                kind: item.kind,
                offerId: item.offerId ?? null,
                offerName: item.offerName ?? null,
                createdAt: item.createdAt,
            })),
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
    };
}

export function toOrderEventSummary(event: OrderEvent): OrderEventSummary<Date> {
    return {
        id: event.id,
        type: event.type,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        message: event.message,
        actorType: event.actorType,
        actorName: event.actorName,
        createdAt: event.createdAt,
    };
}

/** Dashboard view: everything an agent needs to follow the order. */
export function toAdminOrder(
    order: Order,
    events?: OrderEvent[],
    phoneHistory: OrderPhoneHistory | null = null,
    stockWarning: OrderStockWarning | null = null,
): AdminOrder<Date> {
    return {
        ...toPublicOrder(order),
        userId: order.userId ?? null,
        shipmentId: order.shipmentId ?? null,
        shipmentRawStatus: order.shipmentRawStatus ?? null,
        shipmentMessage: order.shipmentMessage ?? null,
        shippingError: order.shippingError ?? null,
        carrierFee: order.carrierFee ?? null,
        callAttempts: order.callAttempts ?? 0,
        postponedUntil: order.postponedUntil ?? null,
        cancelReason: order.cancelReason ?? null,
        stockState: order.stockState ?? 'NONE',
        phoneHistory,
        stockWarning,
        ...(events ? { events: events.map(toOrderEventSummary) } : {}),
    };
}
