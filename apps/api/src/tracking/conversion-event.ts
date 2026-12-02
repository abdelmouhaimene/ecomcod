import type { TrackingContent, TrackingEventName } from '@repo/types';

/** Customer data, kept raw in the outbox; every platform normalizes and hashes its own way. */
export interface ConversionUser {
    /** Algerian mobile in any accepted format. */
    phone?: string | null;
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    city?: string | null;
    state?: string | null;
    /** ISO 3166-1 alpha-2, lowercase. */
    country?: string | null;
    /** Stable customer id (account id or the phone); hashed before sending. */
    externalId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    fbp?: string | null;
    fbc?: string | null;
    ttp?: string | null;
    ttclid?: string | null;
    gclid?: string | null;
    gaClientId?: string | null;
}

/** Platform-neutral event as stored in the outbox. */
export interface ConversionEvent {
    name: TrackingEventName;
    eventId: string;
    /** Unix seconds. */
    eventTime: number;
    sourceUrl?: string | null;
    referrer?: string | null;
    user: ConversionUser;
    currency: string;
    value?: number | null;
    orderId?: string | null;
    contents?: TrackingContent[];
    searchString?: string | null;
}

/** Result of one delivery attempt. `retry` false means the request itself is wrong (bad token, bad id). */
export interface SendResult {
    ok: boolean;
    retry: boolean;
    message: string;
    response: string | null;
}

export interface PixelCredentials {
    pixelId: string;
    accessToken: string;
    testEventCode: string | null;
    /** GOOGLE: GA4 measurement id. */
    measurementId?: string;
    /** GOOGLE: validate against the debug endpoint instead of recording. */
    debug?: boolean;
}

/** Shared ids so the browser pixel and the server event are deduplicated. */
export const orderEventId = (name: 'Lead' | 'Purchase', orderId: string): string =>
    `${name.toLowerCase()}-${orderId}`;
