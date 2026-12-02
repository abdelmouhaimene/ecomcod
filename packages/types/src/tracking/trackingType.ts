/**
 * Ads tracking: browser pixels (Meta, TikTok, Google tag) plus their
 * server-side twins (Meta Conversions API, TikTok Events API, GA4
 * Measurement Protocol). Browser and server send the same event id so each
 * platform keeps one copy of every event.
 */

export const TRACKING_PLATFORMS = ['META', 'TIKTOK', 'GOOGLE'] as const;
export type TrackingPlatform = (typeof TRACKING_PLATFORMS)[number];

/** Store-level event names; each platform adapter maps them to its own. */
export const TRACKING_EVENTS = [
    'PageView',
    'ViewContent',
    'Search',
    'AddToCart',
    'InitiateCheckout',
    'Lead',
    'Purchase',
    'CompleteRegistration',
] as const;
export type TrackingEventName = (typeof TRACKING_EVENTS)[number];

/** Events the browser may relay to the server. Lead/Purchase are built from the order only. */
export const BROWSER_RELAY_EVENTS = [
    'PageView',
    'ViewContent',
    'Search',
    'AddToCart',
    'InitiateCheckout',
    'CompleteRegistration',
] as const satisfies readonly TrackingEventName[];
export type BrowserRelayEventName = (typeof BROWSER_RELAY_EVENTS)[number];

/**
 * When a cash-on-delivery order counts as a Purchase for this pixel:
 * - PLACED: as soon as the customer orders (fast signal, includes fake orders).
 * - CONFIRMED: when an agent confirms it on the phone (server-side only).
 * - DELIVERED: when the carrier delivers it (server-side only, slowest, cleanest).
 * Before CONFIRMED/DELIVERED, the order placement is sent as a Lead.
 */
export const PURCHASE_TRIGGERS = ['PLACED', 'CONFIRMED', 'DELIVERED'] as const;
export type PurchaseTrigger = (typeof PURCHASE_TRIGGERS)[number];

export const TRACKING_EVENT_STATUSES = ['PENDING', 'SENT', 'FAILED', 'SKIPPED'] as const;
export type TrackingEventStatus = (typeof TRACKING_EVENT_STATUSES)[number];

export const TRACKING_EVENT_ORIGINS = ['BROWSER', 'ORDER', 'TEST'] as const;
export type TrackingEventOrigin = (typeof TRACKING_EVENT_ORIGINS)[number];

/** Google Ads conversion labels (`AW-123/<label>`) per event. */
export type GoogleConversionLabels = Partial<Record<TrackingEventName, string>>;

export interface TrackingPixelSettings {
    /** GOOGLE: conversion label per event, for an `AW-` tag. */
    conversionLabels?: GoogleConversionLabels;
    /** GOOGLE: GA4 stream (`G-...`) used for server-side events. */
    measurementId?: string;
    /** GOOGLE: send hashed phone/name with purchases (enhanced conversions). */
    enhancedConversions?: boolean;
}

/** Admin view of a pixel. Secrets are never returned, only whether they are set. */
export interface AdminTrackingPixel<TDate = string> {
    id: string;
    platform: TrackingPlatform;
    name: string;
    /** Meta pixel id, TikTok pixel code, or Google tag id (`AW-...` / `G-...`). */
    pixelId: string;
    enabled: boolean;
    browserEnabled: boolean;
    serverEnabled: boolean;
    hasAccessToken: boolean;
    testEventCode: string | null;
    events: TrackingEventName[];
    purchaseTrigger: PurchaseTrigger;
    settings: TrackingPixelSettings;
    lastSentAt: TDate | null;
    lastError: string | null;
    lastErrorAt: TDate | null;
    createdAt: TDate;
    updatedAt: TDate;
}

export interface TrackingPixelPayload {
    platform: TrackingPlatform;
    name: string;
    pixelId: string;
    enabled?: boolean;
    browserEnabled?: boolean;
    serverEnabled?: boolean;
    /**
     * Meta CAPI token, TikTok Events API token, or GA4 API secret.
     * Omit to keep the stored one; empty string removes it.
     */
    accessToken?: string;
    testEventCode?: string | null;
    events?: TrackingEventName[];
    purchaseTrigger?: PurchaseTrigger;
    settings?: TrackingPixelSettings;
}

/** What the storefront needs to load pixels. Never contains secrets. */
export interface PublicTrackingPixel {
    platform: TrackingPlatform;
    pixelId: string;
    events: TrackingEventName[];
    /** The browser fires Purchase only when the order placement is the purchase. */
    purchaseOnPlacement: boolean;
    conversionLabels?: GoogleConversionLabels;
    enhancedConversions?: boolean;
}

export interface PublicTrackingConfig {
    currency: string;
    /** Pixels the browser loads. */
    pixels: PublicTrackingPixel[];
    /** Browser events the server mirrors: post them to /tracking/events too. */
    relayEvents: BrowserRelayEventName[];
}

export interface TrackingContent {
    id: string;
    name?: string;
    quantity: number;
    price?: number;
}

/** First-party identifiers collected in the browser (cookies and ad click ids). */
export interface TrackingAttribution {
    fbp?: string;
    fbc?: string;
    ttp?: string;
    ttclid?: string;
    gclid?: string;
    gaClientId?: string;
    /** Page where the action happened. */
    sourceUrl?: string;
    referrer?: string;
}

/** Browser → API relay of one event (the server adds IP and user agent). */
export interface TrackingBrowserEventPayload {
    name: BrowserRelayEventName;
    eventId: string;
    value?: number;
    contents?: TrackingContent[];
    searchString?: string;
    attribution?: TrackingAttribution;
}

export interface AdminTrackingEvent<TDate = string> {
    id: string;
    pixelId: string;
    pixelName: string;
    platform: TrackingPlatform;
    eventName: TrackingEventName;
    eventId: string;
    origin: TrackingEventOrigin;
    orderId: string | null;
    orderNumber: string | null;
    status: TrackingEventStatus;
    attempts: number;
    value: number | null;
    lastError: string | null;
    response: string | null;
    createdAt: TDate;
    sentAt: TDate | null;
}

export interface AdminTrackingEventQuery {
    pixelId?: string;
    status?: TrackingEventStatus;
    eventName?: TrackingEventName;
    page?: number;
    limit?: number;
}

export interface AdminTrackingEventList<TDate = string> {
    items: AdminTrackingEvent<TDate>[];
    total: number;
    page: number;
    limit: number;
    /** Last 24 hours, per status. */
    counts: Partial<Record<TrackingEventStatus, number>>;
}

export interface TrackingTestResult {
    ok: boolean;
    eventName: TrackingEventName;
    eventId: string;
    message: string;
    /** Raw platform answer, for troubleshooting. */
    response: string | null;
}
