import type { TrackingEventName } from '@repo/types';
import type { ConversionEvent, PixelCredentials, SendResult } from '../conversion-event.js';
import { compactText, hashed, lowerText, networkFailure, normalizeEmail, phoneDigits, postJson, retryableStatus, truncate } from './normalize.js';

export const META_GRAPH_VERSION = 'v23.0';

/** Our event names are Meta's standard events. */
export const META_EVENT_NAMES: Record<TrackingEventName, string> = {
    PageView: 'PageView',
    ViewContent: 'ViewContent',
    Search: 'Search',
    AddToCart: 'AddToCart',
    InitiateCheckout: 'InitiateCheckout',
    Lead: 'Lead',
    Purchase: 'Purchase',
    CompleteRegistration: 'CompleteRegistration',
};

const list = (value: string | undefined) => (value ? [value] : undefined);

/** One Conversions API event (https://developers.facebook.com/docs/marketing-api/conversions-api). */
export function buildMetaEvent(event: ConversionEvent): Record<string, unknown> {
    const { user } = event;
    const userData: Record<string, unknown> = {
        ph: list(hashed(phoneDigits(user.phone))),
        em: list(hashed(normalizeEmail(user.email))),
        fn: list(hashed(lowerText(user.firstName))),
        ln: list(hashed(lowerText(user.lastName))),
        ct: list(hashed(compactText(user.city))),
        st: list(hashed(compactText(user.state))),
        country: list(hashed(compactText(user.country))),
        external_id: list(hashed(user.externalId?.trim() || null)),
        client_ip_address: user.ip || undefined,
        client_user_agent: user.userAgent || undefined,
        fbp: user.fbp || undefined,
        fbc: user.fbc || undefined,
    };

    const customData: Record<string, unknown> = { currency: event.currency };
    if (event.value !== undefined && event.value !== null) customData.value = event.value;
    if (event.orderId) customData.order_id = event.orderId;
    if (event.searchString) customData.search_string = event.searchString;
    if (event.contents?.length) {
        customData.content_type = 'product';
        customData.content_ids = event.contents.map((content) => content.id);
        customData.contents = event.contents.map((content) => ({
            id: content.id,
            quantity: content.quantity,
            ...(content.price !== undefined ? { item_price: content.price } : {}),
        }));
        customData.num_items = event.contents.reduce((sum, content) => sum + content.quantity, 0);
    }

    return withoutEmpty({
        event_name: META_EVENT_NAMES[event.name],
        event_time: event.eventTime,
        event_id: event.eventId,
        action_source: 'website',
        event_source_url: event.sourceUrl || undefined,
        user_data: withoutEmpty(userData),
        custom_data: customData,
    });
}

export function buildMetaRequest(event: ConversionEvent, credentials: PixelCredentials): Record<string, unknown> {
    return withoutEmpty({
        data: [buildMetaEvent(event)],
        test_event_code: credentials.testEventCode || undefined,
        // In the body, not the URL, so the token never lands in access logs.
        access_token: credentials.accessToken,
    });
}

export async function sendMeta(event: ConversionEvent, credentials: PixelCredentials): Promise<SendResult> {
    const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(credentials.pixelId)}/events`;
    try {
        const { status, text } = await postJson(url, buildMetaRequest(event, credentials));
        if (status >= 200 && status < 300) {
            return { ok: true, retry: false, message: 'Accepted by Meta', response: truncate(text) };
        }
        return { ok: false, retry: retryableStatus(status), message: `Meta ${status}: ${metaError(text)}`, response: truncate(text) };
    } catch (error) {
        return networkFailure(error);
    }
}

function metaError(text: string): string {
    try {
        const body = JSON.parse(text) as { error?: { message?: string; error_user_msg?: string } };
        return body.error?.error_user_msg || body.error?.message || text;
    } catch {
        return text;
    }
}

function withoutEmpty(value: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null));
}
