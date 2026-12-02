import type { TrackingEventName } from '@repo/types';
import type { ConversionEvent, PixelCredentials, SendResult } from '../conversion-event.js';
import { gaClientIdFromCookie, hashed, lowerText, networkFailure, phoneE164, postJson, retryableStatus, sha256, truncate } from './normalize.js';

/** GA4 recommended events. Google Ads imports conversions from GA4. */
export const GOOGLE_EVENT_NAMES: Record<TrackingEventName, string> = {
    PageView: 'page_view',
    ViewContent: 'view_item',
    Search: 'search',
    AddToCart: 'add_to_cart',
    InitiateCheckout: 'begin_checkout',
    Lead: 'generate_lead',
    Purchase: 'purchase',
    CompleteRegistration: 'sign_up',
};

/** GA4 needs a client id; without the `_ga` cookie a stable one is derived from the event. */
export function googleClientId(event: ConversionEvent): string {
    const fromCookie = gaClientIdFromCookie(event.user.gaClientId);
    if (fromCookie) return fromCookie;
    const seed = sha256(event.user.externalId || event.orderId || event.eventId);
    return `${parseInt(seed.slice(0, 8), 16)}.${parseInt(seed.slice(8, 16), 16)}`;
}

/** Measurement Protocol body (https://developers.google.com/analytics/devguides/collection/protocol/ga4). */
export function buildGoogleRequest(event: ConversionEvent): Record<string, unknown> {
    const params: Record<string, unknown> = { currency: event.currency, engagement_time_msec: 1 };
    if (event.value !== undefined && event.value !== null) params.value = event.value;
    if (event.orderId) params.transaction_id = event.orderId;
    if (event.searchString) params.search_term = event.searchString;
    if (event.sourceUrl) params.page_location = event.sourceUrl;
    if (event.contents?.length) {
        params.items = event.contents.map((content) => ({
            item_id: content.id,
            quantity: content.quantity,
            ...(content.name ? { item_name: content.name } : {}),
            ...(content.price !== undefined ? { price: content.price } : {}),
        }));
    }

    const phone = hashed(phoneE164(event.user.phone));
    const address: Record<string, string> = {};
    const firstName = hashed(lowerText(event.user.firstName));
    const lastName = hashed(lowerText(event.user.lastName));
    if (firstName) address.sha256_first_name = firstName;
    if (lastName) address.sha256_last_name = lastName;
    if (event.user.city) address.city = event.user.city.toLowerCase();
    if (event.user.state) address.region = event.user.state.toLowerCase();
    if (event.user.country) address.country = event.user.country.toUpperCase();
    const userData: Record<string, unknown> = {};
    if (phone) userData.sha256_phone_number = [phone];
    if (Object.keys(address).length > 0) userData.address = [address];

    return {
        client_id: googleClientId(event),
        ...(event.user.externalId ? { user_id: sha256(event.user.externalId) } : {}),
        timestamp_micros: event.eventTime * 1_000_000,
        ...(Object.keys(userData).length > 0 ? { user_data: userData } : {}),
        events: [{ name: GOOGLE_EVENT_NAMES[event.name], params }],
    };
}

export async function sendGoogle(event: ConversionEvent, credentials: PixelCredentials): Promise<SendResult> {
    if (!credentials.measurementId) {
        return { ok: false, retry: false, message: 'Set a GA4 measurement id (G-...) for server events.', response: null };
    }
    const host = 'https://www.google-analytics.com';
    const query = new URLSearchParams({ measurement_id: credentials.measurementId, api_secret: credentials.accessToken });
    const url = `${host}/${credentials.debug ? 'debug/mp/collect' : 'mp/collect'}?${query.toString()}`;
    try {
        const { status, text } = await postJson(url, buildGoogleRequest(event));
        if (status < 200 || status >= 300) {
            return { ok: false, retry: retryableStatus(status), message: `Google ${status}`, response: truncate(text) };
        }
        if (credentials.debug) {
            // The debug endpoint lists problems instead of recording the event.
            const body = safeJson(text) as { validationMessages?: { description?: string }[] } | null;
            const problems = body?.validationMessages ?? [];
            if (problems.length > 0) {
                return {
                    ok: false,
                    retry: false,
                    message: problems.map((problem) => problem.description).filter(Boolean).join(' '),
                    response: truncate(text),
                };
            }
            return { ok: true, retry: false, message: 'Valid for GA4 (debug endpoint, not recorded)', response: truncate(text) };
        }
        // The collect endpoint always answers 2xx without details.
        return { ok: true, retry: false, message: 'Sent to GA4', response: text ? truncate(text) : null };
    } catch (error) {
        return networkFailure(error);
    }
}

function safeJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}
