import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecretsCipher } from '../common/secrets-cipher.js';
import type { Order } from '../orders/entities/order.entity.js';
import type { ConversionEvent } from './conversion-event.js';
import { orderConversion, orderValue } from './conversions.service.js';
import { cleanSettings, orderEventsFor, pixelIdProblem, relaysBrowserEvent } from './pixel-rules.js';
import { buildGoogleRequest, googleClientId, sendGoogle } from './platforms/google.js';
import { buildMetaEvent, buildMetaRequest, sendMeta } from './platforms/meta.js';
import { compactText, gaClientIdFromCookie, phoneDigits, phoneE164, sha256 } from './platforms/normalize.js';
import { buildTiktokEvent, sendTiktok } from './platforms/tiktok.js';

const event = (overrides: Partial<ConversionEvent> = {}): ConversionEvent => ({
    name: 'Purchase',
    eventId: 'purchase-order-1',
    eventTime: 1_800_000_000,
    sourceUrl: 'https://shop.test/checkout',
    user: {
        phone: '0555 12 34 56',
        firstName: '  Amina ',
        lastName: 'Benali',
        city: 'Bab Ezzouar',
        state: 'Alger',
        country: 'dz',
        externalId: 'user-1',
        ip: '105.96.1.2',
        userAgent: 'UA',
        fbp: 'fb.1.123.456',
        fbc: 'fb.1.123.abc',
        ttp: 'ttp-cookie',
        ttclid: 'tt-click',
        gaClientId: 'GA1.1.111.222',
    },
    currency: 'DZD',
    value: 4500,
    orderId: 'ORD-1',
    contents: [{ id: 'product-1', name: 'Mouse', quantity: 2, price: 2250 }],
    ...overrides,
});

const pixel = (overrides: Record<string, unknown> = {}) => ({
    platform: 'META' as const,
    enabled: true,
    browserEnabled: true,
    serverEnabled: true,
    accessTokenEncrypted: 'v1:x',
    events: ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Lead', 'Purchase'] as never[],
    purchaseTrigger: 'PLACED' as const,
    settings: {},
    ...overrides,
});

const credentials = { pixelId: '123456789012345', accessToken: 'token', testEventCode: 'TEST123' };

function mockFetch(status: number, body: string) {
    const fetchMock = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('normalization', () => {
    it('turns every Algerian mobile format into E.164', () => {
        for (const raw of ['0555123456', '+213555123456', '00213 555 12 34 56', '555123456']) {
            expect(phoneDigits(raw)).toBe('213555123456');
            expect(phoneE164(raw)).toBe('+213555123456');
        }
        expect(phoneDigits('0213456')).toBeNull();
        expect(phoneDigits('021345678')).toBeNull(); // landline
    });

    it('strips accents and punctuation from places', () => {
        expect(compactText('Aïn Témouchent')).toBe('aintemouchent');
        expect(compactText("Bordj Bou Arréridj")).toBe('bordjbouarreridj');
    });

    it('reads the GA client id from the _ga cookie', () => {
        expect(gaClientIdFromCookie('GA1.1.111.222')).toBe('111.222');
        expect(gaClientIdFromCookie('111.222')).toBe('111.222');
        expect(gaClientIdFromCookie('junk')).toBeNull();
    });
});

describe('Meta Conversions API', () => {
    it('hashes customer data and never sends it in clear', () => {
        const built = buildMetaEvent(event());
        const userData = built.user_data as Record<string, string[] | string>;
        expect(userData.ph).toEqual([sha256('213555123456')]);
        expect(userData.fn).toEqual([sha256('amina')]);
        expect(userData.ct).toEqual([sha256('babezzouar')]);
        expect(userData.country).toEqual([sha256('dz')]);
        expect(userData.fbp).toBe('fb.1.123.456');
        expect(JSON.stringify(built)).not.toContain('555123456');
        expect(JSON.stringify(built)).not.toContain('Amina');
        expect(built).toMatchObject({
            event_name: 'Purchase',
            event_id: 'purchase-order-1',
            action_source: 'website',
            custom_data: { currency: 'DZD', value: 4500, content_ids: ['product-1'], num_items: 2, order_id: 'ORD-1' },
        });
    });

    it('drops empty fields instead of hashing them', () => {
        const built = buildMetaEvent(event({ user: { country: 'dz' } }));
        expect(Object.keys(built.user_data as object)).toEqual(['country']);
    });

    it('puts the token in the body and the test code when set', async () => {
        const fetchMock = mockFetch(200, '{"events_received":1}');
        const result = await sendMeta(event(), credentials);
        expect(result.ok).toBe(true);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).not.toContain('token');
        expect(JSON.parse(init.body as string)).toMatchObject({ access_token: 'token', test_event_code: 'TEST123' });
        expect(buildMetaRequest(event(), { ...credentials, testEventCode: null })).not.toHaveProperty('test_event_code');
    });

    it('does not retry a rejected token but retries server errors', async () => {
        mockFetch(400, '{"error":{"message":"Invalid OAuth access token."}}');
        expect(await sendMeta(event(), credentials)).toMatchObject({ ok: false, retry: false, message: 'Meta 400: Invalid OAuth access token.' });
        mockFetch(503, 'down');
        expect(await sendMeta(event(), credentials)).toMatchObject({ ok: false, retry: true });
    });
});

describe('TikTok Events API', () => {
    it('maps events and hashes the E.164 phone', () => {
        const built = buildTiktokEvent(event());
        expect(built.event).toBe('CompletePayment');
        expect(built.user).toMatchObject({ phone: sha256('+213555123456'), ttclid: 'tt-click', ttp: 'ttp-cookie', ip: '105.96.1.2' });
        expect(buildTiktokEvent(event({ name: 'Lead' })).event).toBe('PlaceAnOrder');
    });

    it('treats a 200 with a non-zero code as a failure', async () => {
        mockFetch(200, '{"code":40001,"message":"Invalid access token"}');
        expect(await sendTiktok(event(), credentials)).toMatchObject({ ok: false, retry: false, message: 'TikTok 40001: Invalid access token' });
        mockFetch(200, '{"code":0,"message":"OK"}');
        expect(await sendTiktok(event(), credentials)).toMatchObject({ ok: true });
    });
});

describe('GA4 Measurement Protocol', () => {
    it('builds a purchase with items, client id and hashed user data', () => {
        const body = buildGoogleRequest(event());
        expect(body).toMatchObject({
            client_id: '111.222',
            events: [{ name: 'purchase', params: { transaction_id: 'ORD-1', value: 4500, items: [{ item_id: 'product-1', quantity: 2 }] } }],
            user_data: { sha256_phone_number: [sha256('+213555123456')] },
        });
    });

    it('derives a stable client id without the cookie', () => {
        const withoutCookie = event({ user: { externalId: 'user-1' } });
        expect(googleClientId(withoutCookie)).toBe(googleClientId(withoutCookie));
        expect(googleClientId(withoutCookie)).toMatch(/^\d+\.\d+$/);
    });

    it('reports validation messages from the debug endpoint', async () => {
        const fetchMock = mockFetch(200, '{"validationMessages":[{"description":"Bad value"}]}');
        const result = await sendGoogle(event(), { ...credentials, measurementId: 'G-ABC123', debug: true });
        expect(result).toMatchObject({ ok: false, message: 'Bad value' });
        expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain('/debug/mp/collect');
        expect(await sendGoogle(event(), credentials)).toMatchObject({ ok: false, retry: false });
    });
});

describe('pixel rules', () => {
    it('validates pixel ids per platform', () => {
        expect(pixelIdProblem('META', '123456789012345')).toBeNull();
        expect(pixelIdProblem('META', 'AW-123')).not.toBeNull();
        expect(pixelIdProblem('TIKTOK', 'C1ABCDEFGHIJ23456789')).toBeNull();
        expect(pixelIdProblem('GOOGLE', 'AW-1234567890')).toBeNull();
        expect(pixelIdProblem('GOOGLE', 'G-ABCD1234')).toBeNull();
        expect(pixelIdProblem('GOOGLE', 'UA-1234-1')).not.toBeNull();
    });

    it('sends Purchase at placement or Lead then Purchase later, per trigger', () => {
        expect(orderEventsFor(pixel(), 'PLACED')).toEqual(['Purchase']);
        expect(orderEventsFor(pixel(), 'CONFIRMED')).toEqual([]);
        const confirmed = pixel({ purchaseTrigger: 'CONFIRMED' });
        expect(orderEventsFor(confirmed, 'PLACED')).toEqual(['Lead']);
        expect(orderEventsFor(confirmed, 'CONFIRMED')).toEqual(['Purchase']);
        expect(orderEventsFor(confirmed, 'DELIVERED')).toEqual([]);
        expect(orderEventsFor(pixel({ purchaseTrigger: 'DELIVERED' }), 'DELIVERED')).toEqual(['Purchase']);
    });

    it('sends nothing for disabled events, pixels without token, or server off', () => {
        expect(orderEventsFor(pixel({ events: ['PageView'] }), 'PLACED')).toEqual([]);
        expect(orderEventsFor(pixel({ accessTokenEncrypted: null }), 'PLACED')).toEqual([]);
        expect(orderEventsFor(pixel({ serverEnabled: false }), 'PLACED')).toEqual([]);
        expect(orderEventsFor(pixel({ enabled: false }), 'PLACED')).toEqual([]);
    });

    it('does not double count on GA4: server sends only what the browser cannot', () => {
        const google = pixel({ platform: 'GOOGLE', settings: { measurementId: 'G-ABCD1234' }, purchaseTrigger: 'CONFIRMED' });
        expect(orderEventsFor(google, 'PLACED')).toEqual([]);
        expect(orderEventsFor(google, 'CONFIRMED')).toEqual(['Purchase']);
        expect(orderEventsFor({ ...google, browserEnabled: false }, 'PLACED')).toEqual(['Lead']);
        expect(orderEventsFor({ ...google, settings: {} }, 'CONFIRMED')).toEqual([]);
        expect(relaysBrowserEvent(google, 'PageView')).toBe(false);
    });

    it('relays browser events to Meta and TikTok, never Lead or Purchase', () => {
        expect(relaysBrowserEvent(pixel(), 'AddToCart')).toBe(true);
        expect(relaysBrowserEvent(pixel({ platform: 'TIKTOK' }), 'PageView')).toBe(true);
        expect(relaysBrowserEvent(pixel(), 'Purchase')).toBe(false);
        expect(relaysBrowserEvent(pixel({ events: ['PageView'] }), 'AddToCart')).toBe(false);
    });

    it('keeps Google settings only for Google pixels', () => {
        expect(cleanSettings('META', { measurementId: 'G-X' })).toEqual({});
        expect(cleanSettings('GOOGLE', { measurementId: ' g-abcd1234 ', conversionLabels: { Purchase: ' abcDEF ', Lead: '' } })).toEqual({
            measurementId: 'G-ABCD1234',
            conversionLabels: { Purchase: 'abcDEF' },
            enhancedConversions: false,
        });
    });
});

describe('order conversions', () => {
    const order = {
        id: 'order-1',
        orderNumber: 'ORD-1',
        source: 'WEB',
        userId: null,
        customerPhone: '0555123456',
        customerEmail: null,
        customerFirstName: 'Amina',
        customerLastName: 'Benali',
        communeName: 'Bab Ezzouar',
        wilayaName: 'Alger',
        subtotal: 6000,
        discount: 1000,
        shippingCost: 400,
        attribution: { fbp: 'fb.1.1.2', ip: '105.96.1.2', userAgent: 'UA', sourceUrl: 'https://shop.test/checkout' },
    } as unknown as Order;

    it('values the goods after discount, without delivery', () => {
        expect(orderValue(order)).toBe(5000);
    });

    it('shares the event id with the browser and groups units per product', () => {
        const conversion = orderConversion(
            order,
            [
                { productId: 'p1', productName: 'Mouse', quantity: 2, unitPrice: 2500 },
                { productId: 'p1', productName: 'Mouse', quantity: 1, unitPrice: 0 },
            ],
            'Purchase',
        );
        expect(conversion).toMatchObject({
            eventId: 'purchase-order-1',
            value: 5000,
            orderId: 'ORD-1',
            sourceUrl: 'https://shop.test/checkout',
            contents: [{ id: 'p1', quantity: 3 }],
            user: { externalId: '213555123456', fbp: 'fb.1.1.2', ip: '105.96.1.2' },
        });
        expect(orderConversion(order, [], 'Lead').eventId).toBe('lead-order-1');
    });
});

describe('SecretsCipher', () => {
    const cipherWith = (key: string) => new SecretsCipher({ get: () => key } as unknown as ConfigService);

    it('round-trips and refuses other keys', () => {
        const key = randomBytes(32).toString('hex');
        const payload = cipherWith(key).encrypt('EAAB-secret');
        expect(payload).not.toContain('EAAB');
        expect(cipherWith(key).decrypt(payload)).toBe('EAAB-secret');
        expect(() => cipherWith(randomBytes(32).toString('hex')).decrypt(payload)).toThrow();
    });

    it('stays bootable without a key but refuses to encrypt', () => {
        const cipher = cipherWith('');
        expect(cipher.available).toBe(false);
        expect(() => cipher.encrypt('x')).toThrow(/SECRETS_ENCRYPTION_KEY/);
    });
});
