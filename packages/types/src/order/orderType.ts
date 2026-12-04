import type { ShipmentStatus } from '../shipping/shippingType.js';
import type { TrackingAttribution } from '../tracking/trackingType.js';

/**
 * Customer and POS order contracts. The API calculates all prices from the
 * current product price and active offers; clients never submit unit prices.
 */
export const ORDER_SOURCES = ['WEB', 'POS'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

/**
 * Web orders (cash on delivery):
 *   NEW -> CONFIRMED | NO_ANSWER | POSTPONED | CANCELLED   (confirmation call)
 *   CONFIRMED -> SHIPPED -> DELIVERED | RETURNED           (follows the carrier)
 *   CONFIRMED -> CANCELLED                                  (parcel not picked up yet)
 * Stock leaves at CONFIRMED and comes back on RETURNED or a later CANCELLED.
 * POS sales are COMPLETED immediately.
 */
export const ORDER_STATUSES = [
    'NEW',
    'NO_ANSWER',
    'POSTPONED',
    'CONFIRMED',
    'SHIPPED',
    'DELIVERED',
    'RETURNED',
    'CANCELLED',
    'COMPLETED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses still waiting for the confirmation call. */
export const ORDER_PENDING_STATUSES: readonly OrderStatus[] = ['NEW', 'NO_ANSWER', 'POSTPONED'];
/** Final statuses: nothing changes them anymore (except carrier payment). */
export const ORDER_FINAL_STATUSES: readonly OrderStatus[] = ['DELIVERED', 'RETURNED', 'CANCELLED', 'COMPLETED'];

/** Cash on delivery: UNPAID -> COLLECTED (carrier holds it) -> PAID (store received it). */
export const ORDER_PAYMENT_STATUSES = ['UNPAID', 'COLLECTED', 'PAID'] as const;
export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

export const ORDER_ITEM_KINDS = ['REGULAR', 'SINGLE_FREE', 'PACK'] as const;
export type OrderItemKind = (typeof ORDER_ITEM_KINDS)[number];

export interface OrderItemPayload {
    skuId: string;
    quantity: number;
}

/**
 * Variant chosen by the client for one or more units of an offered product.
 * Sending several entries for the same product lets each unit have its own SKU.
 * Omitting `quantity` in a single entry keeps the legacy meaning: that SKU
 * covers every unit of the product in the offer.
 */
export interface AppliedOfferSelectionPayload {
    productId: string;
    skuId: string;
    quantity?: number;
}

export interface AppliedOfferPayload {
    offerId: string;
    times: number;
    /** Every unit of every offered product needs an explicit variant choice. */
    selections: AppliedOfferSelectionPayload[];
}

/**
 * Delivery chosen by the customer among the shipping quotes. The API prices
 * it again with the carrier: clients never send a shipping amount for web orders.
 */
export interface OrderShippingPayload {
    carrierCode: string;
    deliveryType: 'HOME' | 'STOP_DESK';
    /** Required for STOP_DESK: an agency id from the quote's `stopDesks`. */
    stopDeskId?: string | null;
}

export interface OrderPayload {
    source: OrderSource;
    /** Regular paid units not already covered by an applied offer. */
    items: OrderItemPayload[];
    offers?: AppliedOfferPayload[];
    /** Full name; derived from first + last name when those are sent. */
    customerName?: string | null;
    /** Required for web orders (carriers need them separately). */
    customerFirstName?: string | null;
    customerLastName?: string | null;
    customerEmail?: string | null;
    /** Normalized Algerian mobile number, e.g. `0555123456`. */
    customerPhone?: string | null;
    wilayaCode?: string | null;
    wilayaName?: string | null;
    communeCode?: string | null;
    communeName?: string | null;
    notes?: string | null;
    /** Required for web orders; priced by the API through the shipping service. */
    shipping?: OrderShippingPayload | null;
    /**
     * POS only: manual shipping cost before free-shipping offers (defaults to 0).
     * Ignored for web orders, whose cost comes from the chosen carrier.
     */
    baseShippingCost?: number;
    taxAmount?: number;
    /** Web only: ad click ids and pixel cookies, for server-side conversions. */
    attribution?: TrackingAttribution | null;
}

export interface PublicOrderItem<TDate = string> {
    id: string;
    skuId: string;
    productId: string;
    sku: string;
    productName: string;
    quantity: number;
    /** Product base price snapshot at checkout; `0` for `SINGLE_FREE` units. */
    unitPrice: number;
    lineTotal: number;
    kind: OrderItemKind;
    offerId: string | null;
    offerName: string | null;
    createdAt: TDate;
}

export interface PublicOrder<TDate = string> {
    id: string;
    orderNumber: string;
    source: OrderSource;
    status: OrderStatus;
    customerName: string | null;
    customerFirstName: string | null;
    customerLastName: string | null;
    customerEmail: string | null;
    customerPhone: string | null;
    wilayaCode: string | null;
    wilayaName: string | null;
    communeCode: string | null;
    communeName: string | null;
    notes: string | null;
    subtotal: number;
    /** Value of free units and pack savings, computed by the API. */
    discount: number;
    shippingCost: number;
    taxAmount: number;
    total: number;
    freeShipping: boolean;
    /** Delivery chosen at checkout (null for POS orders). */
    shippingCarrierCode: string | null;
    shippingCarrierName: string | null;
    deliveryType: 'HOME' | 'STOP_DESK' | null;
    stopDeskId: string | null;
    stopDeskName: string | null;
    paymentStatus: OrderPaymentStatus;
    /** Carrier parcel, once the order is confirmed and sent. */
    trackingNumber: string | null;
    shipmentStatus: ShipmentStatus | null;
    confirmedAt: TDate | null;
    shippedAt: TDate | null;
    deliveredAt: TDate | null;
    returnedAt: TDate | null;
    cancelledAt: TDate | null;
    items: PublicOrderItem<TDate>[];
    createdAt: TDate;
    updatedAt: TDate;
}

export const ORDER_EVENT_TYPES = ['CREATED', 'STATUS', 'NOTE', 'CALL', 'EDIT', 'SHIPMENT', 'PAYMENT', 'STOCK'] as const;
export type OrderEventType = (typeof ORDER_EVENT_TYPES)[number];

export const ORDER_ACTOR_TYPES = ['CUSTOMER', 'ADMIN', 'CARRIER', 'SYSTEM'] as const;
export type OrderActorType = (typeof ORDER_ACTOR_TYPES)[number];

/** One line of an order's history (who did what, and when). */
export interface OrderEventSummary<TDate = string> {
    id: string;
    type: OrderEventType;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus | null;
    message: string | null;
    actorType: OrderActorType;
    actorName: string | null;
    createdAt: TDate;
}

/**
 * Other web orders placed with the same phone number, so the team spots
 * duplicates and customers who often refuse parcels before confirming.
 */
export interface OrderPhoneHistory {
    /** Still in progress: waiting for the call, confirmed or shipped. */
    open: number;
    delivered: number;
    returned: number;
    cancelled: number;
}

/**
 * Stock check for an order still waiting for its confirmation call (stock
 * only leaves on confirmation, so it is not reserved before):
 * - SHORT: current stock no longer covers this order;
 * - SHARED: it covers this order, but not every waiting order wanting the
 *   same items, so confirming others first may leave this one short.
 */
export type OrderStockWarning = 'SHORT' | 'SHARED';

/** What the dashboard sees: the customer view plus internal follow-up data. */
export interface AdminOrder<TDate = string> extends PublicOrder<TDate> {
    userId: string | null;
    shipmentId: string | null;
    /** Raw carrier status and its latest message (failure reason...). */
    shipmentRawStatus: string | null;
    shipmentMessage: string | null;
    /** Last error when sending the parcel to the carrier; null when fine. */
    shippingError: string | null;
    /** Carrier's own delivery fee, when it reports one. */
    carrierFee: number | null;
    callAttempts: number;
    postponedUntil: TDate | null;
    cancelReason: string | null;
    /** NONE: stock untouched; DEDUCTED: units left (confirmed); RESTORED: units came back. */
    stockState: 'NONE' | 'DEDUCTED' | 'RESTORED';
    /** Other orders with this phone; null without a phone. */
    phoneHistory: OrderPhoneHistory | null;
    /** Waiting orders only; null when stock is fine or already taken. */
    stockWarning: OrderStockWarning | null;
    /** Filled on the detail endpoint only. */
    events?: OrderEventSummary<TDate>[];
}

export interface AdminOrderListQuery {
    status?: OrderStatus;
    source?: OrderSource;
    /** Order number, phone, name or tracking number. */
    search?: string;
    page?: number;
    limit?: number;
}

export interface AdminOrderList<TDate = string> {
    items: AdminOrder<TDate>[];
    total: number;
    page: number;
    limit: number;
    /** Orders per status (same filters except status), for the tabs. */
    counts: Partial<Record<OrderStatus, number>>;
}

export interface OrderNotePayload {
    note: string;
}

export interface OrderPostponePayload {
    /** ISO date-time of the next call. */
    postponedUntil: string;
    note?: string | null;
}

export interface OrderCancelPayload {
    reason: string;
}

/** Corrections before confirmation; changing destination or carrier re-prices delivery. */
export interface OrderEditPayload {
    customerFirstName?: string;
    customerLastName?: string;
    customerPhone?: string;
    wilayaCode?: string;
    wilayaName?: string;
    communeCode?: string;
    communeName?: string;
    notes?: string | null;
    shipping?: OrderShippingPayload;
}
