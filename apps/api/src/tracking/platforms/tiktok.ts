import type { TrackingEventName } from '@repo/types';
import type { ConversionEvent, PixelCredentials, SendResult } from '../conversion-event.js';
import { hashed, networkFailure, normalizeEmail, phoneE164, postJson, retryableStatus, truncate } from './normalize.js';

export const TIKTOK_EVENTS_URL = 'https://business-api.tiktok.com/open_api/v1.3/event/track/';

/** TikTok standard events. A cash-on-delivery order placement is a PlaceAnOrder. */
export const TIKTOK_EVENT_NAMES: Record<TrackingEventName, string> = {
    PageView: 'Pageview',
    ViewContent: 'ViewContent',
    Search: 'Search',
    AddToCart: 'AddToCart',
    InitiateCheckout: 'InitiateCheckout',
    Lead: 'PlaceAnOrder',
    Purchase: 'CompletePayment',
    CompleteRegistration: 'CompleteRegistration',
};

/** One Events API 2.0 event (web). */
export function buildTiktokEvent(event: ConversionEvent): Record<string, unknown> {
    const { user } = event;
    const properties: Record<string, unknown> = { currency: event.currency };
    if (event.value !== undefined && event.value !== null) properties.value = event.value;
    if (event.orderId) properties.order_id = event.orderId;
    if (event.searchString) properties.query = event.searchString;
    if (event.contents?.length) {
        properties.content_type = 'product';
        properties.contents = event.contents.map((content) => ({
            content_id: content.id,
            quantity: content.quantity,
            ...(content.name ? { content_name: content.name } : {}),
            ...(content.price !== undefined ? { price: content.price } : {}),
        }));
    }

    return {
        event: TIKTOK_EVENT_NAMES[event.name],
        event_time: event.eventTime,
        event_id: event.eventId,
        user: clean({
            phone: hashed(phoneE164(user.phone)),
            email: hashed(normalizeEmail(user.email)),
            external_id: hashed(user.externalId?.trim() || null),
            ip: user.ip,
            user_agent: user.userAgent,
            ttclid: user.ttclid,
            ttp: user.ttp,
        }),
        properties,
        page: clean({ url: event.sourceUrl, referrer: event.referrer }),
    };
}

export function buildTiktokRequest(event: ConversionEvent, credentials: PixelCredentials): Record<string, unknown> {
    return clean({
        event_source: 'web',
        event_source_id: credentials.pixelId,
        test_event_code: credentials.testEventCode,
        data: [buildTiktokEvent(event)],
    });
}

export async function sendTiktok(event: ConversionEvent, credentials: PixelCredentials): Promise<SendResult> {
    try {
        const { status, text } = await postJson(TIKTOK_EVENTS_URL, buildTiktokRequest(event, credentials), {
            'Access-Token': credentials.accessToken,
        });
        if (status < 200 || status >= 300) {
            return { ok: false, retry: retryableStatus(status), message: `TikTok ${status}`, response: truncate(text) };
        }
        // TikTok answers 200 with a non-zero `code` for business errors.
        let code: number | undefined;
        let message = text;
        try {
            const body = JSON.parse(text) as { code?: number; message?: string };
            code = body.code;
            message = body.message ?? text;
        } catch {
            // Non-JSON success bodies are unexpected; treat them as failures below.
        }
        if (code === 0) return { ok: true, retry: false, message: 'Accepted by TikTok', response: truncate(text) };
        // 40100 = rate limited; 5xxxx = server side.
        const retry = code === 40100 || (code !== undefined && code >= 50000);
        return { ok: false, retry, message: `TikTok ${code ?? '?'}: ${message}`, response: truncate(text) };
    } catch (error) {
        return networkFailure(error);
    }
}

function clean(value: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== ''));
}
