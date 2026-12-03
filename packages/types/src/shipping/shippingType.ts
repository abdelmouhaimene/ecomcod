/**
 * Contracts shared between the shipping service, the API and the dashboard.
 *
 * The shipping service speaks to many Algerian carriers (Yalidine, ZR Express,
 * Noest, Ecotrack-based companies, ...). Everything a client sees is
 * normalized here so the rest of the app never handles carrier-specific data.
 */

/** Home delivery (à domicile) or pickup at a carrier agency (stop-desk). */
export const DELIVERY_TYPES = ['HOME', 'STOP_DESK'] as const;
export type DeliveryType = (typeof DELIVERY_TYPES)[number];

/**
 * Carrier-agnostic shipment lifecycle. Every provider maps its own raw status
 * strings to one of these; the raw value is always kept alongside.
 */
export const SHIPMENT_STATUSES = [
    /** Saved locally, not yet registered at the carrier. */
    'PENDING',
    /** Registered at the carrier, waiting for pickup (en préparation). */
    'READY',
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    /** Waiting for the customer at a stop-desk. */
    'AT_STOP_DESK',
    'DELIVERED',
    /** Attempt failed (no answer, refused, wrong number...). */
    'DELIVERY_FAILED',
    'RETURNING',
    'RETURNED',
    'CANCELLED',
    /** Raw status we could not map yet; see `rawStatus`. */
    'UNKNOWN',
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/**
 * Cash-on-delivery money flow, separate from the delivery status:
 * UNPAID (not collected yet) -> COLLECTED (carrier holds the cash) -> PAID
 * (carrier paid the store). Only ever moves forward.
 */
export const SHIPMENT_PAYMENT_STATUSES = ['UNPAID', 'COLLECTED', 'PAID'] as const;
export type ShipmentPaymentStatus = (typeof SHIPMENT_PAYMENT_STATUSES)[number];

export const TERMINAL_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
    'DELIVERED',
    'RETURNED',
    'CANCELLED',
];

/** Software platform behind a carrier; carriers on one platform share an adapter. */
/** Software platforms; several companies can share one (all Ecotrack companies). */
export const CARRIER_PLATFORMS = ['YALIDINE', 'ECOTRACK', 'ZR_EXPRESS', 'NOEST', 'ZIMOU', 'MAYSTRO'] as const;
export type CarrierPlatform = (typeof CARRIER_PLATFORMS)[number];

export interface CarrierCredentialField {
    key: string;
    label: string;
    /** Secret fields are never returned once saved. */
    secret: boolean;
    /** Optional fields (e.g. a webhook signing secret) don't block enabling. */
    required: boolean;
    help?: string;
}

export interface CarrierCapabilities {
    homeDelivery: boolean;
    stopDesk: boolean;
    webhooks: boolean;
    labels: boolean;
    cancel: boolean;
}

/** Store-level options for one carrier account. */
export interface CarrierAccountSettings {
    /** Wilaya (store code, 69-wilaya system) parcels are shipped from. */
    originWilayaCode: string | null;
    homeDeliveryEnabled: boolean;
    stopDeskEnabled: boolean;
    /** Optional base URL override (sandbox, self-hosted Ecotrack instance...). */
    baseUrl: string | null;
}

/** One carrier from the catalog plus the store's account state for it. */
export interface CarrierSummary<TDate = string> {
    code: string;
    name: string;
    platform: CarrierPlatform;
    /** False while the adapter is still a skeleton. */
    implemented: boolean;
    capabilities: CarrierCapabilities;
    credentialFields: CarrierCredentialField[];
    account: CarrierAccountSummary<TDate> | null;
}

export interface CarrierAccountSummary<TDate = string> {
    enabled: boolean;
    displayName: string | null;
    settings: CarrierAccountSettings;
    /** Saved non-secret values; secret keys are listed in `configuredSecrets`. */
    credentials: Record<string, string>;
    configuredSecrets: string[];
    /** URL to paste in the carrier dashboard to receive status updates. */
    webhookUrl: string;
    lastVerifiedAt: TDate | null;
    lastSyncedAt: TDate | null;
    sortOrder: number;
}

export interface CarrierAccountPayload {
    enabled?: boolean;
    displayName?: string | null;
    /** Keys from the carrier's `credentialFields`; omitted secrets are kept. */
    credentials?: Record<string, string>;
    settings?: Partial<CarrierAccountSettings>;
    sortOrder?: number;
}

/** Parcel size used to compute weight/oversize fees. Centimeters and kilograms. */
export interface ParcelDimensions {
    weight: number;
    length?: number;
    width?: number;
    height?: number;
}

export interface ShippingQuoteRequest {
    wilayaCode: string;
    communeCode: string;
    parcel?: ParcelDimensions;
    declaredValue?: number;
    /** Restrict to some carriers; defaults to every enabled one. */
    carrierCodes?: string[];
}

export interface StopDeskOption {
    id: string;
    name: string;
    address: string | null;
    communeCode: string | null;
}

export interface ShippingQuote {
    carrierCode: string;
    carrierName: string;
    deliveryType: DeliveryType;
    price: number;
    currency: 'DZD';
    estimatedDays: { min: number; max: number } | null;
    /** Only for STOP_DESK: agencies the customer can choose from. */
    stopDesks: StopDeskOption[];
}

export interface ShippingQuoteError {
    carrierCode: string;
    message: string;
}

export interface ShippingQuoteResponse {
    quotes: ShippingQuote[];
    /** Carriers that failed; the others are still usable. */
    errors: ShippingQuoteError[];
}

export interface ShipmentRecipient {
    firstName: string;
    lastName: string;
    phone: string;
    phone2?: string | null;
}

export interface CreateShipmentPayload {
    orderId: string;
    orderNumber: string;
    carrierCode: string;
    deliveryType: DeliveryType;
    wilayaCode: string;
    communeCode: string;
    /** Required when `deliveryType` is STOP_DESK. */
    stopDeskId?: string | null;
    recipient: ShipmentRecipient;
    /** Amount the carrier collects from the customer (COD). */
    codAmount: number;
    declaredValue?: number;
    freeShipping?: boolean;
    productsDescription: string;
    parcel?: ParcelDimensions;
    notes?: string | null;
}

export interface ShipmentEventSummary<TDate = string> {
    status: ShipmentStatus;
    rawStatus: string;
    message: string | null;
    location: string | null;
    occurredAt: TDate;
}

export interface PublicShipment<TDate = string> {
    id: string;
    orderId: string;
    orderNumber: string;
    carrierCode: string;
    deliveryType: DeliveryType;
    trackingNumber: string | null;
    status: ShipmentStatus;
    rawStatus: string | null;
    paymentStatus: ShipmentPaymentStatus;
    rawPaymentStatus: string | null;
    wilayaCode: string;
    communeCode: string;
    stopDeskId: string | null;
    codAmount: number;
    quotedFee: number | null;
    labelUrl: string | null;
    lastError: string | null;
    events: ShipmentEventSummary<TDate>[];
    createdAt: TDate;
    updatedAt: TDate;
}

/**
 * Sent by the shipping service to the API (`POST /v1/internal/shipping/events`)
 * whenever a shipment changes status.
 */
export interface ShipmentStatusEvent {
    shipmentId: string;
    orderId: string;
    orderNumber: string;
    carrierCode: string;
    trackingNumber: string | null;
    status: ShipmentStatus;
    rawStatus: string;
    paymentStatus: ShipmentPaymentStatus;
    rawPaymentStatus: string | null;
    /** Carrier's delivery fee when known. */
    deliveryFee: number | null;
    /** Carrier message for the latest event (failure reason...). */
    message: string | null;
    occurredAt: string;
}

/** Store geography the shipping service matches carriers against. */
export interface ShippingGeoReference {
    wilayas: Array<{ code: string; name_fr: string; name_ar: string }>;
    communes: Array<{ code: string; wilaya_code: string; name_fr: string; name_ar: string }>;
}

/** Carrier location as matched against the store's wilaya/commune codes. */
export const LOCATION_KINDS = ['WILAYA', 'COMMUNE', 'STOP_DESK'] as const;
export type CarrierLocationKind = (typeof LOCATION_KINDS)[number];

export const LOCATION_MATCH_STATUSES = ['AUTO', 'MANUAL', 'UNMATCHED', 'AMBIGUOUS'] as const;
export type LocationMatchStatus = (typeof LOCATION_MATCH_STATUSES)[number];

export interface CarrierLocationSummary {
    id: string;
    carrierCode: string;
    kind: CarrierLocationKind;
    externalId: string;
    name: string;
    wilayaCode: string | null;
    communeCode: string | null;
    matchStatus: LocationMatchStatus;
    /** Store commune codes that looked like a match when AMBIGUOUS. */
    candidates: string[];
    active: boolean;
}

export interface LocationSyncReport {
    carrierCode: string;
    wilayas: number;
    communes: number;
    stopDesks: number;
    unmatched: number;
    ambiguous: number;
    /** Store communes claimed by several carrier communes (flagged AMBIGUOUS). */
    duplicates: number;
}
